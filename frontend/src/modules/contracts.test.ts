import { describe, expect, it } from "vitest"

import { parseModuleCatalog } from "./contracts"

const zeroDigest = "0".repeat(64)
const zeroIntegrity = "sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="

function validCatalog() {
  return {
    schema: "praxis-console-module-catalog-v1",
    revision: "release-2026-12-08",
    shell_contract: "praxis-console-shell-v1",
    modules: [{
      module_key: "praxis-identity",
      owner_service: "praxis-identity",
      version: "0.1.0",
      shell_contract_version: "praxis-console-shell-v1",
      frontend_entry: "/praxis/modules/praxis-identity/0.1.0/praxis-identity-module.v0.1.0.js",
      content_digest_sha256: zeroDigest,
      integrity: zeroIntegrity,
      routes: [{
        path: "/identity/workload-keys",
        export: "mountPraxisIdentityModule",
        required_capabilities: ["praxis_service_workload_key.read"],
      }],
      navigation: [{
        group: "identity",
        key: "workload-keys",
        route: "/identity/workload-keys",
        icon: "key-round",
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
    }],
  }
}

describe("signed module catalog browser contract", () => {
  it("accepts the exact deployment contract", () => {
    const parsed = parseModuleCatalog(validCatalog())
    expect(parsed.modules[0]?.module_key).toBe("praxis-identity")
    expect(parsed.modules[0]?.integrity).toBe(zeroIntegrity)
  })

  it("accepts the bounded organization navigation icon", () => {
    const value = validCatalog()
    value.modules[0]!.navigation[0]!.icon = "network"
    expect(parseModuleCatalog(value).modules[0]!.navigation[0]!.icon).toBe("network")
  })

  it("accepts the bounded member navigation icon", () => {
    const value = validCatalog()
    value.modules[0]!.navigation[0]!.icon = "users"
    expect(parseModuleCatalog(value).modules[0]!.navigation[0]!.icon).toBe("users")
  })

  it("accepts the bounded service account navigation icon", () => {
    const value = validCatalog()
    value.modules[0]!.navigation[0]!.icon = "bot"
    expect(parseModuleCatalog(value).modules[0]!.navigation[0]!.icon).toBe("bot")
  })

  it("accepts a signed self-service route with no administrator capability", () => {
    const value = validCatalog()
    value.modules[0]!.routes[0]!.required_capabilities = []
    value.modules[0]!.navigation[0]!.required_capabilities = []
    expect(parseModuleCatalog(value).modules[0]!.routes[0]!.required_capabilities).toEqual([])
  })

  it.each(["fingerprint", "lock-keyhole", "laptop-key", "workflow", "boxes", "search"])("accepts the %s source navigation icon", (icon) => {
    const value = validCatalog()
    value.modules[0]!.navigation[0]!.icon = icon
    expect(parseModuleCatalog(value).modules[0]!.navigation[0]!.icon).toBe(icon)
  })

  it.each([
    ["unknown catalog field", (value: ReturnType<typeof validCatalog>) => Object.assign(value, { target_tenant_id: "tenant-b" })],
    ["unknown module field", (value: ReturnType<typeof validCatalog>) => Object.assign(value.modules[0]!, { token: "leak" })],
    ["cross-origin entry", (value: ReturnType<typeof validCatalog>) => { value.modules[0]!.frontend_entry = "https://evil.example/module.js" }],
    ["entry query", (value: ReturnType<typeof validCatalog>) => { value.modules[0]!.frontend_entry += "?revision=other" }],
    ["digest mismatch", (value: ReturnType<typeof validCatalog>) => { value.modules[0]!.content_digest_sha256 = `1${zeroDigest.slice(1)}` }],
    ["future console version", (value: ReturnType<typeof validCatalog>) => { value.modules[0]!.minimum_console_version = "2.0.0" }],
    ["reserved shell route", (value: ReturnType<typeof validCatalog>) => {
      value.modules[0]!.routes[0]!.path = "/overview"
      value.modules[0]!.navigation[0]!.route = "/overview"
    }],
    ["unknown navigation group", (value: ReturnType<typeof validCatalog>) => { value.modules[0]!.navigation[0]!.group = "tenant-upload" }],
    ["unknown navigation icon", (value: ReturnType<typeof validCatalog>) => { value.modules[0]!.navigation[0]!.icon = "script" }],
    ["navigation capability drift", (value: ReturnType<typeof validCatalog>) => { value.modules[0]!.navigation[0]!.required_capabilities = ["praxis_service_workload_key.create"] }],
    ["unknown localized label field", (value: ReturnType<typeof validCatalog>) => Object.assign(value.modules[0]!.navigation[0]!.labels, { "en-GB": "Keys" })],
    ["broad API prefix", (value: ReturnType<typeof validCatalog>) => { value.modules[0]!.api_bindings[0]!.path_prefixes = ["/"] }],
    ["unsafe API method", (value: ReturnType<typeof validCatalog>) => { value.modules[0]!.api_bindings[0]!.methods = ["CONNECT"] }],
    ["missing browser session path", (value: ReturnType<typeof validCatalog>) => { value.modules[0]!.api_bindings[0]!.browser_session_path = "" }],
    ["browser session overlaps API", (value: ReturnType<typeof validCatalog>) => { value.modules[0]!.api_bindings[0]!.browser_session_path = "/api/identity-management/v1/auth" }],
  ])("rejects %s", (_name, change) => {
    const value = validCatalog()
    change(value)
    expect(() => parseModuleCatalog(value)).toThrow("console.module_catalog_invalid")
  })
})
