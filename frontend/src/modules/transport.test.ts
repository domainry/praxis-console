import { Buffer } from "node:buffer"
import { webcrypto } from "node:crypto"

import { afterEach, describe, expect, it, vi } from "vitest"

import type { IdentitySession } from "../auth-client"
import type { ConsoleSourceModule } from "./contracts"

const session: IdentitySession = {
  session_id: "console-session-1",
  tenant_id: "tenant-1",
  access_token: "human-console-token-must-stay-in-shell",
  default_role: "member",
  permissions: ["praxis_service_workload_key.read", "code.control_resources.read"],
  user: { id: "user-1", user_id: "user-1" },
}

const module: ConsoleSourceModule = {
  module_key: "praxis-identity",
  owner_service: "praxis-identity",
  version: "0.1.0",
  shell_contract_version: "praxis-console-shell-v1",
  frontend_entry: "/praxis/modules/praxis-identity/0.1.0/praxis-identity-module.v0.1.0.js",
  content_digest_sha256: "0".repeat(64),
  integrity: "sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
  routes: [{ path: "/identity/workload-keys", export: "mountPraxisIdentityModule", required_capabilities: ["praxis_service_workload_key.read"] }],
  navigation: [{
    group: "identity", key: "workload-keys", route: "/identity/workload-keys", icon: "key-round",
    labels: { "en-US": "Workload keys", "zh-CN": "工作负载密钥", "ja-JP": "ワークロードキー" },
    required_capabilities: ["praxis_service_workload_key.read"],
  }],
  api_bindings: [{
    audience: "praxis-identity",
    path_prefixes: ["/api/identity-management/v1/"],
    methods: ["GET", "POST"],
    browser_session_path: "/api/identity/v1/auth",
  }],
  locales: ["en-US", "zh-CN", "ja-JP"],
  minimum_console_version: "0.1.0",
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe("Source Owner Fetch Broker", () => {
  it("approves OAuth with the Identity credential and the browser's request cookie", async () => {
    const fetch = targetFlow("praxis-identity")
    vi.stubGlobal("crypto", webcrypto)
    vi.stubGlobal("fetch", fetch)
    const { approveApplicationLogin } = await import("./transport")
    await approveApplicationLogin(session, "pending")
    const approval = fetch.mock.calls.find(([path]) => path === "/oauth2/approve")
    expect(approval?.[1]).toMatchObject({ method: "POST", credentials: "same-origin", redirect: "error" })
    expect(new Headers(approval?.[1]?.headers).get("Authorization")).toBe(`Bearer ${targetToken("praxis-identity")}`)
    expect(approval?.[1]?.body).toBe(JSON.stringify({ request: "pending" }))
  })

  it("uses PKCE and injects only the exact target-audience token into an allowed request", async () => {
    const trustedFetch = targetFlow("praxis-identity")
    vi.stubGlobal("crypto", webcrypto)
    vi.stubGlobal("fetch", trustedFetch)
    const { clearSourceModuleSessions, sourceModuleRequest } = await import("./transport")
    const attackerFetch = vi.fn(async () => new Response("stolen"))
    vi.stubGlobal("fetch", attackerFetch)

    await sourceModuleRequest(session, module, {
      audience: "praxis-identity",
      path: "/api/identity-management/v1/service-workload-keys?limit=25",
      init: {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": "request-a" },
        body: "{}",
        credentials: "include",
        redirect: "follow",
      },
    })

    expect(attackerFetch).not.toHaveBeenCalled()
    const business = trustedFetch.mock.calls.find(([target]) => String(target).includes("/api/identity-management/v1/service-workload-keys"))
    expect(business).toBeDefined()
    const [target, init] = business!
    expect(target).toBe("/api/identity-management/v1/service-workload-keys?limit=25")
    expect(init?.credentials).toBe("omit")
    expect(init?.redirect).toBe("error")
    const headers = new Headers(init?.headers)
    expect(headers.get("Authorization")).toBe(`Bearer ${targetToken("praxis-identity")}`)
    expect(headers.get("Authorization")).not.toContain(session.access_token)
    expect(headers.get("Idempotency-Key")).toBe("request-a")

    const exchange = trustedFetch.mock.calls.find(([candidate]) => new URL(String(candidate), window.location.origin).pathname.endsWith("/code/exchange"))
    expect(JSON.parse(String(exchange?.[1]?.body))).toEqual({
      tenant_id: session.tenant_id,
      code: "one-time-code",
      return_url: `${window.location.origin}/api/identity/v1/auth/callback`,
      code_verifier: expect.any(String),
    })

    await clearSourceModuleSessions()
    const logout = trustedFetch.mock.calls.find(([candidate]) => new URL(String(candidate), window.location.origin).pathname.endsWith("/logout"))
    expect(JSON.parse(String(logout?.[1]?.body))).toEqual({ tenant_id: session.tenant_id })
    expect(String(logout?.[1]?.body)).not.toContain(session.access_token)
  })

  it("forwards Identity authoring preconditions only inside the signed API binding", async () => {
    const trustedFetch = targetFlow("praxis-identity")
    vi.stubGlobal("crypto", webcrypto)
    vi.stubGlobal("fetch", trustedFetch)
    const { sourceModuleRequest } = await import("./transport")
    const organizationModule: ConsoleSourceModule = {
      ...module,
      api_bindings: [{
        audience: "praxis-identity",
        path_prefixes: ["/api/identity-management/v1/"],
        methods: ["GET", "POST", "PATCH"],
        browser_session_path: "/api/identity/v1/auth",
      }],
    }
    await sourceModuleRequest(session, organizationModule, {
      audience: "praxis-identity",
      path: "/api/identity-management/v1/organization-units/orgunit-1",
      init: {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "Builder-Task-ID": "organization-unit-update.request-a",
          "Idempotency-Key": "request-a",
          "Expected-Schema-Hash": "a".repeat(64),
        },
        body: "{}",
      },
    })
    const business = trustedFetch.mock.calls.find(([target]) => String(target).includes("/api/identity-management/v1/organization-units/orgunit-1"))
    const headers = new Headers(business?.[1]?.headers)
    expect(headers.get("Builder-Task-ID")).toBe("organization-unit-update.request-a")
    expect(headers.get("Expected-Schema-Hash")).toBe("a".repeat(64))
    expect(headers.get("Authorization")).toBe(`Bearer ${targetToken("praxis-identity")}`)
  })

  it("routes Control through its target session and refreshes at most once after a 401", async () => {
    const trustedFetch = targetFlow("praxis-control", true)
    vi.stubGlobal("crypto", webcrypto)
    vi.stubGlobal("fetch", trustedFetch)
    const { sourceModuleRequest } = await import("./transport")
    const controlModule: ConsoleSourceModule = {
      ...module,
      module_key: "praxis-control",
      owner_service: "praxis-control",
      api_bindings: [{
        audience: "praxis-control",
        path_prefixes: ["/api/control-management/v1/"],
        methods: ["GET"],
        browser_session_path: "/api/code/v1/auth",
      }],
    }
    const response = await sourceModuleRequest(session, controlModule, {
      audience: "praxis-control",
      path: "/api/control-management/v1/runtimes?page=1&page_size=25",
    })
    expect(response.status).toBe(200)
    const refreshes = trustedFetch.mock.calls.filter(([target]) => String(target).includes("/api/code/v1/auth/refresh"))
    expect(refreshes).toHaveLength(1)
    expect(JSON.parse(String(refreshes[0]?.[1]?.body))).toEqual({ tenant_id: session.tenant_id })
    expect(trustedFetch.mock.calls.filter(([target]) => String(target).includes("/api/control-management/v1/runtimes"))).toHaveLength(2)
    await expect(sourceModuleRequest(session, controlModule, { audience: "praxis-control", path: "/api/code/runtimes" })).rejects.toThrow("console.module_request_denied")
  })

  it("finishes target-cookie cleanup before opening the newly selected organization", async () => {
    const nextSession = { ...session, session_id: "console-session-2", tenant_id: "tenant-2" }
    const started = deferred<void>()
    const firstExchange = deferred<Response>()
    const normalFlow = targetFlow("praxis-identity")
    const events: string[] = []
    const trustedFetch = vi.fn(async (target: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(target), window.location.origin).pathname
      if (path.endsWith("/code/exchange") || path.endsWith("/logout")) {
        const tenantID = JSON.parse(String(init?.body)).tenant_id as string
        events.push(`${path.split("/").at(-1)}:${tenantID}`)
        if (path.endsWith("/logout")) return new Response(null, { status: 204 })
        if (tenantID === session.tenant_id) {
          started.resolve()
          return firstExchange.promise
        }
        return targetSessionResponse("praxis-identity", tenantID)
      }
      return normalFlow(target, init)
    })
    vi.stubGlobal("crypto", webcrypto)
    vi.stubGlobal("fetch", trustedFetch)
    const { clearSourceModuleSessions, sourceModuleRequest } = await import("./transport")
    const input = { audience: "praxis-identity", path: "/api/identity-management/v1/sso/domains" }
    const previous = expect(sourceModuleRequest(session, module, input)).rejects.toThrow("console.module_session_cancelled")
    await started.promise
    const cleanup = clearSourceModuleSessions(session)
    const current = sourceModuleRequest(nextSession, module, input)
    firstExchange.resolve(targetSessionResponse("praxis-identity"))
    await previous
    await cleanup
    expect((await current).status).toBe(200)
    await expect(sourceModuleRequest(session, module, input)).rejects.toThrow("console.module_session_cancelled")
    expect(events).toEqual(["exchange:tenant-1", "logout:tenant-1", "exchange:tenant-2"])
    const business = trustedFetch.mock.calls.filter(([url]) => String(url) === input.path)
    expect(business).toHaveLength(1)
    expect(new Headers(business[0][1]?.headers).get("Authorization")).toBe(`Bearer ${targetToken("praxis-identity", nextSession.tenant_id)}`)
  })

  it("drops an in-flight reply when the module unmounts without retrying it", async () => {
    const started = deferred<void>()
    const businessResponse = deferred<Response>()
    const normalFlow = targetFlow("praxis-identity")
    const input = { audience: "praxis-identity", path: "/api/identity-management/v1/sso/domains" }
    const trustedFetch = vi.fn(async (target: RequestInfo | URL, init?: RequestInit) => {
      if (target !== input.path) return normalFlow(target, init)
      started.resolve()
      return businessResponse.promise
    })
    vi.stubGlobal("crypto", webcrypto)
    vi.stubGlobal("fetch", trustedFetch)
    const { sourceModuleRequest } = await import("./transport")
    const controller = new AbortController()
    const pending = expect(sourceModuleRequest(session, module, input, controller.signal)).rejects.toMatchObject({ name: "AbortError" })
    await started.promise
    controller.abort()
    businessResponse.resolve(new Response(null, { status: 401 }))
    await pending
    expect(trustedFetch.mock.calls.some(([url]) => String(url).endsWith("/refresh"))).toBe(false)
  })

  it("fails closed before code exchange when the callback state is not exact", async () => {
    const trustedFetch = targetFlow("praxis-identity", false, true)
    vi.stubGlobal("crypto", webcrypto)
    vi.stubGlobal("fetch", trustedFetch)
    const { sourceModuleRequest } = await import("./transport")
    await expect(sourceModuleRequest(session, module, {
      audience: "praxis-identity",
      path: "/api/identity-management/v1/service-workload-keys",
    })).rejects.toThrow("console.module_authorization_failed")
    const paths = trustedFetch.mock.calls.map(([target]) => new URL(String(target), window.location.origin).pathname)
    expect(paths.filter((path) => path === "/api/auth/authorize")).toHaveLength(1)
    expect(paths.some((path) => path.endsWith("/code/exchange") || path.startsWith("/api/identity-management/"))).toBe(false)
  })

  it("limits binary requests to bounded plugin ZIP uploads and replays the same bytes after refresh", async () => {
    const audience = "praxis-plugins"
    const trustedFetch = targetFlow(audience, true)
    vi.stubGlobal("crypto", webcrypto)
    vi.stubGlobal("fetch", trustedFetch)
    const { sourceModuleRequest } = await import("./transport")
    const plugins: ConsoleSourceModule = {
      ...module, owner_service: audience, module_key: audience,
      api_bindings: [{ audience, path_prefixes: ["/api/plugins-management/v1/"], methods: ["GET", "POST"], browser_session_path: "/api/plugins/v1/auth" }],
    }
    const path = "/api/plugins-management/v1/packages/upload?kind=skill&update_policy=notify"
    const bytes = new Uint8Array([80, 75, 3, 4])
    const init = {method:"POST", headers:{"Content-Type":"application/zip"}, body:bytes.buffer}
    for (const input of [
      {path: "/api/plugins-management/v1/catalog", init}, {path, init:{...init, method:"GET"}},
      {path, init:{...init, headers:{"Content-Type":"application/json"}}},
      {path, init:{...init, body:new ArrayBuffer(20*1024*1024+1)}},
      {path, init:{...init, body:"a".repeat(128*1024+1)}},
    ]) {
      await expect(sourceModuleRequest(session, plugins, { audience, ...input })).rejects.toThrow("console.module_request_denied")
    }
    expect(trustedFetch).not.toHaveBeenCalled()
    const request = sourceModuleRequest(session, plugins, { audience, path, init })
    bytes.fill(0)
    await request
    const sent = trustedFetch.mock.calls.filter(([url]) => url === path)
    expect(sent).toHaveLength(2)
    for (const [, options] of sent) expect(Array.from(new Uint8Array(options?.body as ArrayBuffer))).toEqual([80, 75, 3, 4])
  })

  it.each([
    ["wrong audience", { audience: "praxis-secret", path: "/api/identity-management/v1/service-workload-keys" }],
    ["wrong method", { audience: "praxis-identity", path: "/api/identity-management/v1/service-workload-keys", init: { method: "TRACE" } }],
    ["cross origin", { audience: "praxis-identity", path: "https://evil.example/api/identity-management/v1/service-workload-keys" }],
    ["encoded traversal", { audience: "praxis-identity", path: "/api/identity-management/v1/%2e%2e/private" }],
    ["double-encoded traversal", { audience: "praxis-identity", path: "/api/identity-management/v1/%252e%252e/private" }],
    ["raw traversal", { audience: "praxis-identity", path: "/api/identity-management/v1/../private" }],
    ["credential header", { audience: "praxis-identity", path: "/api/identity-management/v1/service-workload-keys", init: { headers: { Authorization: "Bearer attacker" } } }],
  ])("rejects %s without making a network request", async (_name, input) => {
    const trustedFetch = vi.fn(async () => new Response("{}"))
    vi.stubGlobal("crypto", webcrypto)
    vi.stubGlobal("fetch", trustedFetch)
    const { sourceModuleRequest } = await import("./transport")
    await expect(sourceModuleRequest(session, module, input)).rejects.toThrow("console.module_request_denied")
    expect(trustedFetch).not.toHaveBeenCalled()
  })
})

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((complete) => { resolve = complete })
  return { promise, resolve }
}

function targetFlow(audience: string, firstBusinessUnauthorized = false, wrongState = false) {
  let businessRequests = 0
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const target = new URL(String(input), window.location.origin)
    if (target.pathname === "/api/auth/authorize") {
      const callback = target.searchParams.get("redirect_uri")!
      const state = wrongState ? "attacker-state" : target.searchParams.get("state")!
      const response = new Response(null, { status: 204 })
      Object.defineProperty(response, "url", { value: `${callback}?code=one-time-code&state=${state}` })
      return response
    }
    if (target.pathname.endsWith("/code/exchange") || target.pathname.endsWith("/refresh")) {
      return targetSessionResponse(audience)
    }
    if (target.pathname === "/api/console/observations") return new Response(null, { status: 204 })
    businessRequests += 1
    if (firstBusinessUnauthorized && businessRequests === 1) return new Response("", { status: 401 })
    return new Response(JSON.stringify({ items: [] }), { status: 200, headers: { "Content-Type": "application/json" } })
  })
}

function targetSessionResponse(audience: string, tenantID = session.tenant_id) {
  return new Response(JSON.stringify({
    session_id: `${audience}-session-1`,
    tenant_id: tenantID,
    access_token: targetToken(audience, tenantID),
    expires_at: new Date(Date.now() + 5 * 60_000).toISOString(),
  }), { status: 200, headers: { "Content-Type": "application/json" } })
}

function targetToken(audience: string, tenantID = session.tenant_id) {
  const encoded = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url")
  return `${encoded({ alg: "ES256", typ: "JWT" })}.${encoded({ aud: audience, tenant_id: tenantID, exp: Math.floor(Date.now() / 1000) + 300 })}.trusted-signature`
}
