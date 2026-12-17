import "../components/ResourceChoice";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { SourceModuleHost } from "./contracts";
import { connectionProvisioner, routeGrantIssuer } from "../project-client";

const workspace = process.env.PRAXIS_MODULE_WORKSPACE;
it.runIf(workspace)(
  "reads all provider model pages without publishing prices, routes or invocation grants",
  async () => {
    const owner = "praxis-llm-gateway",
      path = "/models/connections";
    const dir = resolve(workspace!, owner, "backend/internal/httpapi/frontendmodule/assets");
    const module = JSON.parse(readFileSync(resolve(dir, "module.json"), "utf8"));
    const entry = module.routes.find((r: { path: string }) => r.path === path).export;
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
    const caps = new Set([
      "secret.tenant.manage",
      "model.connection.manage",
      "model.pricing.manage",
      "model.route.manage",
    ]);
    const prices: string[] = [],
      routes: string[] = [],
      keys: string[] = [],
      grants: string[] = [];
    const saved: unknown[] = [],
      published: unknown[] = [];
    let synced = false;
    const request: SourceModuleHost["request"] = async (call) => {
      const key = new Headers(call.init?.headers).get("Idempotency-Key")!;
      if (call.init?.method !== "POST")
        return Response.json({ items: call.path.includes("/connections?") ? saved : published });
      const body = JSON.parse(String(call.init.body));
      if (call.path.endsWith("/connections/discover")) {
        if (body.connection_key) {
          if (body.cursor === "page-two") {
            synced = true;
            return Response.json({models:["beta","gamma"]});
          }
          expect(body).toEqual({ connection_key: "openai-main", connection_revision: "v1" });
          return Response.json({models:["alpha","beta"],next:"page-two"});
        }
        return Response.json({ models: ["alpha", "beta", "gamma"] });
      }
      if (call.path.endsWith("/tenant-secrets")) return Response.json({ secret_id: "stored" });
      if (call.path.endsWith("/use-grants")) {
        if (body.purpose === "model_discovery")
          expect(body.route_revision).toBe(
            "sha256:f0fcb8045f01dcb214cc33f334f0698deeb5dfd0d97ba29a6a6400a73651eabc",
          );
        else {
          expect(body.purpose).toBe("native_model_provider");
          grants.push(key);
        }
        return Response.json({ grant_id: "grant-" + body.route_key });
      }
      const ok = (data: unknown) => Response.json(data, { status: 201, headers: { ETag: '"1"' } });
      if (call.path.endsWith("/connections")) {
        saved.push({ ...body, status: "active", revision: 1 });
        return ok(saved[0]);
      }
      if (call.path.endsWith("/pricing-revisions")) {
        prices.push(body.pricing_revision);
        expect(body.input_provider_micros_per_million).toBe(1234567);
        return ok({ ...body, status: "published", revision: 1 });
      }
      if (call.path.endsWith("/routes")) {
        keys.push(key);
        routes.push(body.upstream_model);
        expect(body.grants[0].grant_id).toBe("grant-" + body.route_key);
        if (routes.length === 2) return Response.json({}, { status: 503 });
        expect(body.publisher_only).toBe(true);
        delete body.publisher_only;
        body.routing_policy={strategy:"primary",access_rules:[{scope_type:"user",scope_id:"current-user",effect:"allow",status:"active"}]};
        delete body.grants;
        const result = { ...body, status: "published", revision: 1 };
        published.push(result);
        return ok(result);
      }
      throw new Error(call.path);
    };
    const node = document.body.appendChild(document.createElement("div"));
    const originalLang = document.documentElement.lang;
    document.documentElement.lang = "en-US";
    const instance = mount(node, {
      locale: "en-US",
      modelSession:"test-tenant/user",
      hasCapability: (k) => caps.has(k),
      request,
      requestActionAssurance: vi.fn(),
      issueRouteGrant: routeGrantIssuer(owner, path, caps, request),
      provisionSecretGrant: connectionProvisioner(owner, path, caps, request),
    });
    try {
      fireEvent.click(await screen.findByRole("button", { name: "Publish connection" }));
      fireEvent.keyDown(await screen.findByRole("combobox", { name: "Provider" }), { key: "ArrowDown" });
      fireEvent.click(await screen.findByText("OpenAI", { selector: "[role=option] strong" }));
      fireEvent.change(document.querySelector('input[type="password"]')!, {
        target: { value: "example-credential" },
      });

      fireEvent.click(screen.getByRole("button", { name: "Publish" }));
      fireEvent.click(await screen.findByRole("button", {name:"View models"}));
      await screen.findByText("gamma");
      expect(synced).toBe(true);
      expect(screen.getAllByText("beta")).toHaveLength(1);
      expect(screen.queryByRole("checkbox")).toBeNull();
      expect(prices).toEqual([]);
      expect(routes).toEqual([]);
      expect(keys).toEqual([]);
      expect(grants).toEqual([]);
    } finally {
      document.documentElement.lang = originalLang;
      instance.unmount();
      node.remove();
      vi.unstubAllGlobals();
    }
  },
  12000,
);
