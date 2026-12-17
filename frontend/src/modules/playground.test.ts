import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { SourceModuleRegistration } from "./contracts";
import { choiceDirectory } from "./choiceDirectory";
import { loadSourceModule } from "./loader";
import { sourceModuleRequest } from "./transport";
import type { AuthorizedModuleRoute } from "./useSourceModules";
import type { IdentitySession } from "../auth-client";

vi.mock("./loader", () => ({ loadSourceModule: vi.fn() }));
vi.mock("./transport", () => ({ sourceModuleRequest: vi.fn() }));
const workspace = process.env.PRAXIS_MODULE_WORKSPACE;
it.runIf(workspace)(
  "loads signed module choices, selects only an owned ready workspace and runs a published route",
  async () => {
    const registrations = new Map<string, SourceModuleRegistration>();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
        unobserve() {}
      },
    );
    vi.stubGlobal("__PRAXIS_CONSOLE_SOURCE_MODULE_REGISTRY_V1__", {
      register(m: SourceModuleRegistration) {
        registrations.set(m.moduleKey, m);
      },
    });
    const node = document.body.appendChild(document.createElement("div"));
    let mounted: { unmount(): void } | undefined;
    try {
      for (const owner of ["praxis-llm-gateway", "praxis-control", "praxis-secret"]) {
        const dir = resolve(workspace!, owner, "backend/internal/httpapi/frontendmodule/assets");
        const manifest = JSON.parse(readFileSync(resolve(dir, "module.json"), "utf8"));
        await import(/* @vite-ignore */ resolve(dir, manifest.frontend_entry.split("/").pop()));
        expect(typeof registrations.get(owner)?.provideChoices).toBe("function");
      }
      vi.mocked(loadSourceModule).mockResolvedValue(registrations.get("praxis-control")!);
      vi.mocked(sourceModuleRequest).mockImplementation(async (_s, _m, input) => {
        expect(input.audience).toBe("praxis-control");
        expect(input.path).toContain("user_id=user-1");
        const items = ["ready", "stopped", "ready"].map((state, i) => ({
          workspace_id: "ws-" + i,
          runtime_id: "run-" + i,
          relative_path: "/workspaces/ws-" + i,
          user_id: i === 2 ? "other" : "user-1",
          execution_profile: "standard",
          state,
          created_at_ms: 1765368000000,
          updated_at_ms: 1765368000000,
        }));
        return Response.json({ items, page: 1, page_size: 100, total: items.length });
      });
      const session = { user: { id: "user-1" } } as IdentitySession;
      const caps = new Set(["model.route.manage", "code.control_resources.read"]);
      const choices = choiceDirectory(
        session,
        "en-US",
        "/models/routes",
        new Map([["/code/resources", { module: { module_key: "praxis-control" } } as AuthorizedModuleRoute]]),
        caps,
        new AbortController().signal,
      );
      const route = {
        route_key: "primary",
        route_revision: "rev-1",
        protocol: "openai_chat",
        upstream_model: "example",
        connection_key: "conn",
        connection_revision: "v1",
        pricing_revision: "price",
        max_request_bytes: 100000,
        max_output_tokens: 200,
        max_requests_per_minute: 25,
        max_concurrent_invocations: 2,
        max_invocation_duration_ms: 60000,
        status: "published",
        revision: 1,
      };
      const mount = registrations.get("praxis-llm-gateway")!.exports.mountPraxisModelRoutesModule!;
      const keys = new Set<string>();
      for (const allowed of [false, true]) {
        if (allowed) caps.add("model.invoke");
        mounted = mount(node, {
          locale: "en-US",
          hasCapability: (name) => caps.has(name),
          requestActionAssurance: vi.fn(),
          choices,
          request: async (call) => {
            if (call.init?.method !== "POST") return Response.json({ items: [route] });
            expect(call.path).toBe("/api/model-management/v1/routes/primary/playground");
            expect(JSON.parse(String(call.init.body))).toEqual({
              workspace_id: "ws-0",
              runtime_id: "run-0",
              protocol: "openai_chat",
              route_revision: "rev-1",
              prompt: "hello",
              max_output_tokens: 200,
            });
            keys.add(new Headers(call.init.headers).get("Idempotency-Key")!);
            if (keys.size === 1)
              return Response.json({ code: "llm_gateway.context_rejected" }, { status: 403 });
            return Response.json({
              request_id: "req-1",
              reply: "answer",
              input_tokens: 4,
              output_tokens: 5,
              cache_read_tokens: 1,
              cache_write_tokens: 2,
              elapsed_ms: 37,
            });
          },
        });
        await screen.findByText("primary");
        if (!allowed) {
          expect(screen.queryByText("Playground")).toBeNull();
          mounted.unmount();
          mounted = undefined;
          continue;
        }
        fireEvent.click(await screen.findByRole("button", { name: "Playground" }));
        await screen.findByText(/workspaces\/ws-0/);
        expect(screen.queryByText(/workspaces\/ws-[12]/)).toBeNull();
        fireEvent.change(screen.getByLabelText("Prompt"), { target: { value: "hello" } });
        const send = screen.getByRole("button", { name: "Send prompt" });
        await waitFor(() => expect(send).toBeEnabled());
        fireEvent.click(send);
        await screen.findByText(/Guard did not approve/);
        fireEvent.click(send);
        await screen.findByText("answer");
        expect(screen.getByText(/37 ms.*input 4.*output 5.*cache read 1.*cache write 2/)).toBeTruthy();
        expect(keys.size).toBe(2);
      }
    } finally {
      mounted?.unmount();
      node.remove();
      vi.unstubAllGlobals();
    }
  },
  12000,
);
