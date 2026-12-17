import "../components/ResourceChoice";
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { fireEvent, screen, waitFor, within } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { connectionProvisioner, routeGrantIssuer } from "../project-client"
import type { SourceModuleBrokerRequest, SourceModuleHost } from "./contracts"

const own = "secret.tenant.manage"
const git = ["praxis-control", "/code/repositories", "code.repository_connections.manage"] as const
const model = ["praxis-llm-gateway", "/models/connections", "model.connection.manage"] as const

it("only provides tenant provisioning to authorized connection editors", () => {
  for (const [owner, path, permission] of [git, model]) {
    expect(connectionProvisioner(owner, path, new Set([permission]), vi.fn())).toBeUndefined()
    expect(connectionProvisioner(owner, path, new Set([own]), vi.fn())).toBeUndefined()
    expect(connectionProvisioner(owner, "/other", new Set([own, permission]), vi.fn())).toBeUndefined()
  }
})

it.each([git, model])("provisions %s credentials through tenant management", async (owner, path, permission) => {
  const request = vi.fn<SourceModuleHost["request"]>()
    .mockResolvedValueOnce(Response.json({secret_id: "secret-a"}))
    .mockResolvedValueOnce(Response.json({grant_id: "grant-a"}))
  const provision = connectionProvisioner(owner, path, new Set([own, permission]), request)!
  const purpose = owner === git[0] ? "git_discovery" : "model_discovery"
  const kind = owner === git[0] ? "bearer_token" : "provider_api_key"
  const input = { name: "example", kind, purpose, secretValue: "token", connectionKey: "main" } as const
  await expect(provision(input)).resolves.toEqual({secretId: "secret-a", grantId: "grant-a"})
  const calls = request.mock.calls.map(([call]) => call)
  const base = "/api/secret-management/v1/tenant-secrets"
  expect(calls.map(c => c.path)).toEqual([base, base+"/secret-a/use-grants"])
  for (const c of calls) {
    expect(c.audience).toBe("praxis-secret")
    expect(c.init?.method).toBe("POST")
    expect(new Headers(c.init?.headers).get("Idempotency-Key")).toBeTruthy()
  }
  expect(JSON.parse(String(calls[0].init?.body))).toEqual({name: "example", kind, secret_value: btoa("token")})
  expect(JSON.parse(String(calls[1].init?.body))).toMatchObject({connection_key: "main", purpose})
})

// Run against built sibling modules only in a multi-repository checkout.
const workspace = process.env.PRAXIS_MODULE_WORKSPACE
type Mount = (node: HTMLElement, host: SourceModuleHost) => {unmount(): void}
afterEach(() => { vi.unstubAllGlobals() })

it.runIf(workspace).each([git, model])("submits %s quick setup without typing identifiers", async (owner, path, permission) => {
  const assets = resolve(workspace!, owner, "backend/internal/httpapi/frontendmodule/assets")
  const descriptor = JSON.parse(readFileSync(resolve(assets, "module.json"), "utf8"))
  const entry = descriptor.routes.find((r: {path: string}) => r.path === path).export
  let mount!: Mount
  vi.stubGlobal("ResizeObserver", class {observe(){} disconnect(){} unobserve(){}})
  vi.stubGlobal("__PRAXIS_CONSOLE_SOURCE_MODULE_REGISTRY_V1__", {
    register(module: {exports: Record<string, Mount>}) { mount = module.exports[entry] },
  })
  await import(/* @vite-ignore */ resolve(assets, descriptor.frontend_entry.split("/").pop()))
  const isGit = owner === git[0]
  const calls: SourceModuleBrokerRequest[] = []
  const request: SourceModuleHost["request"] = async call => {
    if (call.init?.method !== "POST") return Response.json(isGit ? {items: [], page: 1, page_size: 25, total: 0} : {items: []})
    if (call.path === "/api/control-management/v1/git-repositories/discover") {
      expect(calls).toHaveLength(0)
      return Response.json({items:[],more:false})
    }
    if (call.path === "/api/model-management/v1/connections/discover") {
      const input = JSON.parse(String(call.init.body))
      expect(call.audience).toBe(model[0])
      expect(input.api_key).toBe("example-credential")
      return Response.json(input.cursor === "more" ? {models:["last-model"]} :
        {models:Array.from({length:15}, (_,i) => "model-"+i), next:"more"})
    }
    calls.push(call)
    if (call.audience === "praxis-secret") return Response.json(calls.length === 1 ? {secret_id:"secret-a"} : {grant_id:"grant-a"})
    if (calls.length === 3) return Response.json({}, {status:503})
    const body = JSON.parse(String(call.init.body))
    return Response.json(isGit ? {
      connection_id: body.connection_id, provider: "github", upstream_origin: "https://github.com",
      credential_configured: true, revision: "sha256:"+"a".repeat(64), active: true,
    } : {...body, status: "active", revision: 1}, {status: 201, headers: {ETag: '"1"'}})
  }
  for (const allowed of [false, true]) {
    const node = document.body.appendChild(document.createElement("div"))
    const caps = new Set([permission, "code.repositories.read", ...(allowed ? [own] : [])])
    const originalLang = document.documentElement.lang;
    document.documentElement.lang = "en-US";
    const instance = mount(node, { locale:"en-US", hasCapability: c => caps.has(c), request,
      requestActionAssurance: vi.fn(), provisionSecretGrant: connectionProvisioner(owner, path, caps, request) })
    try {
      if (isGit) fireEvent.click(await screen.findByRole("tab", {name:"Connections"}))
      fireEvent.click(await screen.findByRole("button", {name: isGit ? "New connection" : "Publish connection"}))
      const dialog = await screen.findByRole("dialog")
      if (!allowed) {
        expect(within(dialog).getByText(/Quick setup requires permission/)).toBeTruthy()
        expect(dialog.querySelector('input[type="password"]')).toBeNull()
        continue
      }
      if (!isGit) {
        fireEvent.keyDown(await screen.findByRole("combobox", { name: "Provider" }), { key: "ArrowDown" });
        fireEvent.click(await screen.findByText("OpenAI", { selector: "[role=option] strong" }));
      }
      fireEvent.change(dialog.querySelector('input[type="password"]')!, {target: {value:"example-credential"}})
      if (!isGit) {
        fireEvent.click(within(dialog).getByText("Test connection"))
        await within(dialog).findByText("model-14")
        fireEvent.click(within(dialog).getByText("加载更多模型"))
        await within(dialog).findByText("last-model")
        expect(within(dialog).getByText("model-14")).toBeTruthy()
      }
      fireEvent.click(within(dialog).getByRole("button", {name: isGit ? "Create connection" : "Publish"}))
      await waitFor(() => expect(calls.length).toBe(3))
      {
        const grant = JSON.parse(String(calls[1].init?.body))
        expect(grant).toMatchObject({purpose:isGit?"git_discovery":"model_discovery",auto_renew:true})
        expect(grant.route_revision).toMatch(/^sha256:[a-f0-9]{64}$/)
        expect(grant.connection_revision).toEqual(grant.route_revision)
      }
      expect(calls[2].path).toBe(isGit ? "/api/control-management/v1/git-connections" : "/api/model-management/v1/connections")
      expect(JSON.parse(String(calls[2].init?.body))).toMatchObject({credential_secret_id:"secret-a", credential_grant_id:"grant-a"})
      expect(calls[2].init?.body).not.toContain("example-credential")
      await within(dialog).findByText(/Submit again to resume/)
      fireEvent.click(within(dialog).getByRole("button", {name: isGit ? "Create connection" : "Publish"}))
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
      expect(calls).toHaveLength(4)
      expect(calls[3].init?.body).toEqual(calls[2].init?.body)
      const keys = calls.map(c => new Headers(c.init?.headers).get("Idempotency-Key"))
      expect(keys[2]).toBeTruthy()
      expect(keys[3]).toEqual(keys[2])
    } finally {
      document.documentElement.lang = originalLang;
      instance.unmount()
      node.remove()
    }
  }
})

it("pins a Git repository grant to the binding digest and actual connection revision", async () => {
  const request = vi.fn<SourceModuleHost["request"]>().mockResolvedValue(Response.json({grant_id: "grant-one"}))
  const caps = new Set([own, "code.repository_bindings.manage"])
  const issue = routeGrantIssuer(git[0], git[1], caps, request)!
  expect(routeGrantIssuer(git[0], git[1], new Set([own]), request)).toBeUndefined()
  const connectionRevision = "sha256:"+"a".repeat(64)
  const routeRevision = "sha256:"+"b".repeat(64)
  await expect(issue({secretId: "secret-a", connectionKey:"main", connectionRevision, routeKey:"one", routeRevision})).resolves.toBe("grant-one")
  const [call] = request.mock.calls[0]
  expect(call.path).toBe("/api/secret-management/v1/tenant-secrets/secret-a/use-grants")
  expect(JSON.parse(String(call.init?.body))).toMatchObject({auto_renew:true, route_key:"one", route_revision:routeRevision, connection_key:"main", connection_revision:connectionRevision, purpose:"git_repository"})
})

it("requests an exact provider route grant independently of the connection name", async () => {
  const request = vi.fn<SourceModuleHost["request"]>().mockResolvedValue(Response.json({grant_id: "route-grant"}))
  const caps = new Set([own, "model.route.manage", model[2]])
  const issue = routeGrantIssuer(model[0], "/models/routes", caps, request)!
  await issue({ secretId: "secret-a", connectionKey: "openai", connectionRevision: "v1", routeKey: "engineering", routeRevision: "v2" })
  const [call] = request.mock.calls[0]
  expect(JSON.parse(String(call.init?.body))).toMatchObject({
    auto_renew:true, route_key:"engineering", route_revision:"v2", connection_key:"openai", connection_revision:"v1", purpose:"native_model_provider",
  })
})

it("recovers lost write responses and skips the secret once confirmed", async () => {
  const requests: string[] = []
  const applied = new Map<string, string>()
  const provision = connectionProvisioner(git[0], git[1], new Set([own, git[2]]), async call => {
    const key = new Headers(call.init?.headers).get("Idempotency-Key")!
    requests.push(key)
    const body = String(call.init?.body)
    if (!applied.has(key)) {
      applied.set(key, body)
      throw new TypeError("response lost")
    }
    expect(body).toEqual(applied.get(key))
    return Response.json(key.startsWith("secret-") ? {secret_id:"stored"} : {grant_id:"issued"})
  })!
  let savedSecretId: string | undefined
  const input = {name:"example", kind:"bearer_token", purpose:"git_discovery", connectionKey:"main",
    setupId:"example", secretValue:"credential", onSecretCreated: (id: string) => { savedSecretId=id }} as const
  await expect(provision(input)).rejects.toThrow("response lost")
  await expect(provision(input)).rejects.toThrow("response lost")
  await expect(provision({...input, secretValue:"", savedSecretId})).resolves.toEqual({secretId:"stored",grantId:"issued"})
  expect(requests).toEqual(["secret-example","secret-example","grant-example","grant-example"])
  expect(applied.size).toBe(2)
})
