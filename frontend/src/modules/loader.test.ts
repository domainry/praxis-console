import { afterEach, describe, expect, it, vi } from "vitest"

import type { ConsoleSourceModule, SourceModuleRegistration } from "./contracts"
import { forgetSourceModule, loadSourceModule } from "./loader"

function sourceModule(): ConsoleSourceModule {
  return {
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
    api_bindings: [{ audience: "praxis-identity", path_prefixes: ["/api/identity-management/v1/"], methods: ["GET", "POST"], browser_session_path: "/api/identity/v1/auth" }],
    locales: ["en-US", "zh-CN", "ja-JP"],
    minimum_console_version: "0.1.0",
  }
}

function registration(overrides: Partial<SourceModuleRegistration> = {}): SourceModuleRegistration {
  return {
    moduleKey: "praxis-identity",
    ownerService: "praxis-identity",
    version: "0.1.0",
    exports: { mountPraxisIdentityModule: vi.fn(() => ({ unmount: vi.fn() })) },
    ...overrides,
  }
}

afterEach(() => {
  vi.useRealTimers()
  forgetSourceModule(sourceModule())
  document.querySelectorAll("script[data-praxis-source-module]").forEach((element) => element.remove())
})

describe("trusted Source Owner module loader", () => {
  it("pins the browser fetch with module type, same-origin path, SRI, and no referrer before registration", async () => {
    const loading = loadSourceModule(sourceModule())
    const script = document.querySelector<HTMLScriptElement>('script[data-praxis-source-module="praxis-identity@0.1.0"]')
    expect(script).not.toBeNull()
    expect(script?.type).toBe("module")
    expect(script?.getAttribute("src")).toBe("/praxis/modules/praxis-identity/0.1.0/praxis-identity-module.v0.1.0.js")
    expect(script?.integrity).toBe("sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=")
    expect(script?.crossOrigin).toBe("anonymous")
    expect(script?.referrerPolicy).toBe("no-referrer")

    window.__PRAXIS_CONSOLE_SOURCE_MODULE_REGISTRY_V1__?.register(registration())
    script?.dispatchEvent(new Event("load"))
    await expect(loading).resolves.toMatchObject({ moduleKey: "praxis-identity", ownerService: "praxis-identity", version: "0.1.0" })
  })

  it("reports a shared asset load once across concurrent and cached page visits", async () => {
    const observe = vi.fn()
    const first = loadSourceModule(sourceModule(), observe)
    const second = loadSourceModule(sourceModule(), observe)
    window.__PRAXIS_CONSOLE_SOURCE_MODULE_REGISTRY_V1__?.register(registration())
    document.querySelector("script[data-praxis-source-module]")?.dispatchEvent(new Event("load"))
    await Promise.all([first, second])
    await loadSourceModule(sourceModule(), observe)
    expect(observe).toHaveBeenCalledExactlyOnceWith("succeeded")
  })

  it("rejects a registration whose Source Owner does not match the signed catalog", async () => {
    const loading = loadSourceModule(sourceModule())
    const script = document.querySelector<HTMLScriptElement>('script[data-praxis-source-module="praxis-identity@0.1.0"]')
    window.__PRAXIS_CONSOLE_SOURCE_MODULE_REGISTRY_V1__?.register(registration({ ownerService: "praxis-secret" }))
    script?.dispatchEvent(new Event("load"))
    await expect(loading).rejects.toThrow("console.module_registration_invalid")
    expect(script?.isConnected).toBe(false)
  })

  it("fails closed when the browser rejects the network response or SRI", async () => {
    const loading = loadSourceModule(sourceModule())
    const script = document.querySelector<HTMLScriptElement>('script[data-praxis-source-module="praxis-identity@0.1.0"]')
    script?.dispatchEvent(new Event("error"))
    await expect(loading).rejects.toThrow("console.module_integrity_or_network_failed")
    expect(script?.isConnected).toBe(false)
  })

  it("fails closed when a loaded module never registers its signed identity", async () => {
    vi.useFakeTimers()
    const loading = loadSourceModule(sourceModule())
    const script = document.querySelector<HTMLScriptElement>('script[data-praxis-source-module="praxis-identity@0.1.0"]')
    script?.dispatchEvent(new Event("load"))

    const rejection = expect(loading).rejects.toThrow("console.module_registration_timeout")
    await vi.advanceTimersByTimeAsync(15_000)
    await rejection
    expect(script?.isConnected).toBe(false)
  })
})
