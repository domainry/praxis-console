import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { SourceModuleHost } from "./contracts";

const workspace = process.env.PRAXIS_MODULE_WORKSPACE;
it.runIf(workspace)(
  "confirms sourced prices and preserves all four decimal token rates across publication and detail view",
  async () => {
    const dir = resolve(workspace!, "praxis-llm-gateway/backend/internal/httpapi/frontendmodule/assets");
    const module = JSON.parse(readFileSync(resolve(dir, "module.json"), "utf8"));
    const entry = module.routes.find((r: { path: string }) => r.path === "/models/pricing").export;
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
      register(m: { exports: Record<string, Mount> }) {
        mount = m.exports[entry];
      },
    });
    await import(/* @vite-ignore */ resolve(dir, module.frontend_entry.split("/").pop()));
    const records: unknown[] = [];
    const node = document.body.appendChild(document.createElement("div"));
    const instance = mount(node, {
      locale: "en-US",
      hasCapability: () => true,
      requestActionAssurance: vi.fn(),
      request: async (call) => {
        if (call.init?.method !== "POST") return Response.json({ items: records });
        const row = { ...JSON.parse(String(call.init.body)), revision: 1, status: "published" };
        records.push(row);
        return Response.json(row, { status: 201, headers: { ETag: '"1"' } });
      },
    });
    try {
      fireEvent.click(await screen.findByRole("button", { name: "Publish pricing" }));
      const dialog = within(await screen.findByRole("dialog"));
      expect(dialog.queryByRole("link", { name: "Official rates" })).toBeNull();
      expect(dialog.getByText(/2026-12-16/)).toBeTruthy();
      fireEvent.keyDown(dialog.getByRole("combobox", { name: "Rate preset" }), { key: "ArrowDown" });
      fireEvent.click(await screen.findByRole("option", { name: /claude-sonnet-4-6.*3\.75/ }));
      expect(await dialog.findByDisplayValue("3.75")).toHaveValue("3.75");
      expect(dialog.getByRole("link", { name: "Official rates" }).getAttribute("href")).toContain("platform.claude.com");
      const confirm = dialog.getByRole("checkbox");
      const publish = dialog.getByRole("button", { name: "Publish" });
      fireEvent.click(publish);
      expect(records).toHaveLength(0);
      fireEvent.click(confirm);
      const value = (label: string, amount: string) =>
        fireEvent.change(dialog.getByLabelText(label + " provider / 1M"), { target: { value: amount } });
      value("Input", "0.0000001");
      expect(confirm).not.toBeChecked();
      fireEvent.click(confirm);
      fireEvent.click(publish);
      expect(records).toHaveLength(0);
      value("Input", "0.000001");
      value("Output", "8.123456");
      value("Cache read", "0");
      value("Cache write", "0.765432");
      fireEvent.click(confirm);
      fireEvent.click(publish);
      const revision = await screen.findByText(/^price-claude-sonnet/);
      expect(records).toHaveLength(1);
      expect(records[0]).toMatchObject({
        currency: "USD",
        input_provider_micros_per_million: 1,
        output_provider_micros_per_million: 8123456,
        cache_read_provider_micros_per_million: 0,
        cache_write_provider_micros_per_million: 765432,
      });
      fireEvent.click(revision.closest("button")!);
      const details = within(await screen.findByRole("complementary"));
      for (const amount of ["0.000001", "8.123456", "0.00", "0.765432"])
        expect(details.getByText(amount)).toBeTruthy();
    } finally {
      instance.unmount();
      node.remove();
      vi.unstubAllGlobals();
    }
  },
);
