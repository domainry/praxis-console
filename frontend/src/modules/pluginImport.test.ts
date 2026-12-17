import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { SourceModuleHost } from "./contracts";

const workspace = process.env.PRAXIS_MODULE_WORKSPACE;
it.runIf(workspace)("registers the plugin module and reads the imported version after reopening", async () => {
  const assets = resolve(workspace!, "praxis-plugins/backend/internal/governance/assets");
  const manifest = JSON.parse(readFileSync(resolve(assets, "module.json"), "utf8"));
  type Mount = (node: HTMLElement, host: SourceModuleHost) => { unmount(): void };
  let mount!: Mount;
  vi.stubGlobal("__PRAXIS_CONSOLE_SOURCE_MODULE_REGISTRY_V1__", {
    register(module: { exports: Record<string, Mount> }) {
      mount = module.exports.mountPraxisPluginsModule;
    },
  });
  const node = document.body.appendChild(document.createElement("div"));
  const config = { command: "npx", args: ["-y", "@demo/docs@1.0.0"], env: { DOC_KEY: "secret://docs" } };
  let stored: unknown;
  const host: SourceModuleHost = {
    locale: "zh-CN",
    hasCapability: () => true,
    requestActionAssurance: vi.fn(),
    request: async (call) => {
      if (call.path.endsWith("/packages/upload")) {
        stored = JSON.parse(String(call.init?.body));
        return Response.json({ id: "v1" });
      }
      if (call.path.endsWith("/packages/v1/analyze")) {
        expect(call.init?.method).toBe("POST");
        return Response.json({status:"analyzed"});
      }
      expect(call.path).not.toMatch(/\/(install|invoke)$/);
      if (call.path.includes("/catalog?"))
        return Response.json({ items: [
          { name: "飞书", plugin_key: "feishu", kind: "saas", status: "approved", source_type: "builtin" },
          { name: "GitHub", plugin_key: "github", kind: "saas", status: "approved", denied_tools: ["delete_repo"] },
        ] });
      if (call.path.includes("/packages/versions"))
        return Response.json({
          items: [
            {
              id: "v1",
              plugin_key: "docs",
              kind: "mcp",
              version: "1.0.0",
              status: "pending_analysis",
              package_sha256: "signed",
              manifest: { import: stored },
            },
            {
              id: "blocked-id",
              plugin_key: "blocked",
              kind: "skill",
              version: "1",
              status: "analysis_failed",
              static_report: {
                passed: false,
                blocking_count: 1,
                findings: [
                  {
                    rule: "hardcoded_secret_marker",
                    severity: "blocking",
                    file: "SKILL.md",
                    evidence: "raw private material",
                  },
                ],
              },
            },
            {
              id: "failed-id",
              plugin_key: "failed",
              kind: "skill",
              version: "1",
              status: "analysis_failed",
              static_report: { passed: true },
              ai_report: { complete: false },
            },
            {
              id: "ready-id",
              plugin_key: "ready",
              kind: "skill",
              version: "1",
              status: "analyzed",
              manifest: { tools: ["list_files"] },
              package_sha256: "sha",
              static_report: { passed: true, package_sha256: "sha" },
              ai_report: {
                purpose: "lists files",
                complete: true,
                package_sha256: "sha",
                read_write_scope: ["list_files"],
                request_id: "a",
                model: "demo",
                risk_level: "high",
                input_tokens: 5,
                output_tokens: 5,
                evidence_refs: ["SKILL.md:4"],
              },
            },
          ],
        });
      return Response.json({ items: [], total: 0 });
    },
  };
  try {
    await import(/* @vite-ignore */ resolve(assets, manifest.frontend_entry.split("/").pop()));
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
    let instance = mount(node, host);
    fireEvent.click(await screen.findByText("飞书"));
    const pane = screen.getByRole("complementary", { name: "飞书" });
    expect(pane.textContent).not.toContain("false");
    expect(document.documentElement.dataset.praxisInspectorOpen).toBe("true");
    fireEvent.click(screen.getByText("GitHub"));
    expect(screen.getByRole("complementary", { name: "GitHub" })).toBe(pane);
    expect(pane.textContent).toContain("delete_repo");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(document.documentElement.dataset.praxisInspectorOpen).toBeUndefined();
    fireEvent.click(await screen.findByText("添加插件"));
    fireEvent.click(screen.getByText("MCP 服务"));
    fireEvent.input(await screen.findByRole("textbox", { name: "MCP JSON" }), {
      target: { value: JSON.stringify({ mcpServers: { docs: config } }) },
    });
    fireEvent.click(screen.getByText("导入并分析"));
    const openRow = async (key: string, action: string) => {
      const row = (await screen.findByText(key)).closest("tr")!;
      const target = Array.from(row.querySelectorAll("button")).find(b=>b.textContent===action);
      expect(target).toBeDefined();
      fireEvent.click(target!);
    };
    await screen.findByRole("table");
    expect(node.querySelectorAll("tbody tr")).toHaveLength(4);
    expect(node.querySelector("tbody details")).toBeNull();
    expect(screen.getByText("重新分析")).toBeTruthy();
    await openRow("blocked", "查看报告");
    expect(screen.getByText(/疑似硬编码凭据/)).toBeTruthy();
    expect(screen.queryByText(/raw private material/)).toBeNull();
    expect(screen.queryByText("批准发布")).toBeNull();
    expect(document.querySelector("dialog[open]")).toBeNull();
    fireEvent.click(screen.getByText("收起"));
    await openRow("ready", "审批");
    expect(screen.getByText("SKILL.md:4")).toBeTruthy();
    expect(screen.getByRole("link", {name: "前往审批中心"}).getAttribute("href")).toBe("#company/approvals");
    expect(stored).toEqual({ plugin_key: "docs", version: "1.0.0", kind: "mcp", mcp: config });
    instance.unmount();
    instance = mount(node, host);
    fireEvent.click(await screen.findByText(/待审批 \(/));
    await openRow("docs","详情");
    fireEvent.click(await screen.findByText("来源与运行配置"));
    expect(JSON.parse(document.querySelector(".praxis-inspector-pane pre")!.textContent!)).toEqual(stored);
    expect(screen.queryByText("安装并试用")).toBeNull();
    expect(screen.queryByText("调用已安装版本")).toBeNull();
    expect(document.querySelector("dialog[open]")).toBeNull();
    fireEvent.click(screen.getByText("收起"));
    fireEvent.click(screen.getByText("插件列表"));
    fireEvent.click(await screen.findByText("添加插件"));
    fireEvent.click(await screen.findByText("导入决策纪要"));
    await screen.findByRole("table");
    expect(stored).toEqual({
      market: "decision-notes",
      plugin_key: "decision-notes",
      version: "1.0.0",
      kind: "skill",
    });
    instance.unmount();
  } finally {
    node.remove();
    vi.unstubAllGlobals();
  }
});
