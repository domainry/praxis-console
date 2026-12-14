import { describe, expect, it } from "vitest"

import type { ConsoleSourceModule } from "./contracts"
import { authorizedModuleRoutes } from "./useSourceModules"

const module = {
  module_key: "praxis-identity",
  routes: [{
    path: "/identity/workload-keys",
    export: "mountPraxisIdentityModule",
    required_capabilities: ["praxis_service_workload_key.read"],
  }],
} as ConsoleSourceModule

describe("Source Owner direct route authorization", () => {
  it("does not resolve a direct route without its exact capability", () => {
    expect(authorizedModuleRoutes([module], new Set()).has("/identity/workload-keys")).toBe(false)
    expect(authorizedModuleRoutes([module], new Set(["praxis_service_workload_key.create"])).has("/identity/workload-keys")).toBe(false)
  })

  it("resolves the route only with its signed required capability", () => {
    expect(authorizedModuleRoutes([module], new Set(["praxis_service_workload_key.read"])).has("/identity/workload-keys")).toBe(true)
  })

  it("resolves a signed authenticated self-service route without an administrator capability", () => {
    const selfService = { ...module, routes: [{ ...module.routes[0]!, path: "/identity/account-security", required_capabilities: [] }] }
    expect(authorizedModuleRoutes([selfService], new Set()).has("/identity/account-security")).toBe(true)
  })
})
