import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { SourceModuleHost } from "./contracts";

const workspace = process.env.PRAXIS_MODULE_WORKSPACE;
it.runIf(workspace)(
  "previews the combined releases, verifies all samples, stops and compensates failed activation",
  async () => {
    const assets = resolve(workspace!, "praxis-llm-guard/crates/praxis-llm-guard/assets");
    const manifest = JSON.parse(readFileSync(resolve(assets, "module.json"), "utf8"));
    type Mount = (node: HTMLElement, host: SourceModuleHost) => { unmount(): void };
    let mount!: Mount;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
        unobserve() {}
      },
    );
    vi.stubGlobal("__PRAXIS_CONSOLE_SOURCE_MODULE_REGISTRY_V1__", {
      register(module: { exports: Record<string, Mount> }) {
        mount = module.exports.mountPraxisGuardPoliciesModule;
      },
    });
    const node = document.body.appendChild(document.createElement("div"));
    let moduleInstance: ReturnType<Mount> | undefined;
    const releases = new Map<
      string,
      {
        definition: Record<string, unknown>;
        active: boolean;
        revision: number;
        rollout_percentage: number;
        activated_at?: number;
      }
    >();
    let simulations = 0;
    try {
      await import(/* @vite-ignore */ resolve(assets, manifest.frontend_entry.split("/").pop()));
      moduleInstance = mount(node, {
        locale: "zh-CN",
        hasCapability: () => true,
        requestActionAssurance: vi.fn(),
        request: async (call) => {
          const body = JSON.parse(String(call.init?.body ?? "{}"));
          if (call.path.endsWith("/conversation-messages/simulate")) {
            if (!releases.size) {
              const rules = body.detector.rules;
              expect(rules.at(-1).condition.value).toBe("project alpha");
              const n = simulations++;
              return Response.json({
                contract_version:"conversation-message-simulation-v1", scenario_id:body.scenario_id,
                verdict:n%2 ? "allow" : "block", risk_level:n%2 ? "low" : "high", risk_score:n%2 ? 0 : 90,
                reason_codes:n%2 ? [] : [rules[12+n/2].rule_id],
                policy_revision:body.policy.release_id,detector_release:body.detector.release_id,
              });
            }
            const n = simulations++;
            if (n >= 8) return Response.json({}, { status: 503 });
            expect(body.detector.rules).toHaveLength(16);
            return Response.json({
              contract_version: "conversation-message-simulation-v1",
              scenario_id: body.scenario_id,
              verdict: n % 2 ? "allow" : "block",
              risk_level: n % 2 ? "low" : "high",
              risk_score: n % 2 ? 0 : 90,
              reason_codes: n % 2 ? [] : [body.detector.rules[12 + n / 2].rule_id],
              policy_revision: body.policy.release_id,
              detector_release: body.detector.release_id,
            });
          }
          const isPolicy = call.path.includes("/policy-releases");
          const key = isPolicy ? "policy" : "detector";
          if (call.init?.method === "GET") {
            const items = releases.has(key) ? [releases.get(key)] : [];
            return Response.json({ total: items.length, items });
          }
          if (call.path.endsWith("-releases")) {
            releases.set(key, {
              definition: {
                ...body,
                release_id: key + "-release",
                contract_version: isPolicy
                  ? "conversation-message-policy-v1"
                  : "conversation-message-detector-release-v1",
                created_at: Date.now(),
              },
              active: false,
              revision: 1,
              rollout_percentage: 0,
            });
          } else {
            const release = releases.get(key)!;
            expect(new Headers(call.init?.headers).get("If-Match")).toBe('"' + release.revision + '"');
            release.revision++;
            release.active = call.path.endsWith("/activate");
            if (!release.active) expect(call.init?.body).toBeUndefined();
            release.rollout_percentage = release.active ? 100 : 0;
            if (release.active) release.activated_at = Date.now();
            else delete release.activated_at;
          }
          return Response.json(releases.get(key), { headers: { ETag: '"' + releases.get(key)!.revision + '"' } });
        },
      });
      fireEvent.click(await screen.findByText("企业安全模板"));
      const dialog = within(await screen.findByRole("dialog"));
      await dialog.findByText(/源码外发/);
      const keyword = dialog.getByPlaceholderText(/输入一个内部项目代号/);
      fireEvent.change(keyword, {target:{value:"Project  ALPHA"}});
      fireEvent.click(dialog.getByText("仅演练"));
      await dialog.findByText(/5 组样本验证通过/);
      expect(simulations).toBe(10);
      expect(releases.size).toBe(0);
      simulations = 0;
      fireEvent.change(keyword, {target:{value:""}});
      fireEvent.click(dialog.getByText("启用并验证"));
      await dialog.findByText(/4 组正反样本演练通过/);
      expect(simulations).toBe(8);
      fireEvent.click(dialog.getByText("停用模板"));
      await dialog.findByText("模板已停用。");
      fireEvent.click(dialog.getByText("启用并验证"));
      await dialog.findByText(/模板未生效/);
      expect(simulations).toBe(9);
      expect([...releases.values()].every((r) => !r.active)).toBe(true);
    } finally {
      moduleInstance?.unmount();
      node.remove();
      vi.unstubAllGlobals();
    }
  },
);
