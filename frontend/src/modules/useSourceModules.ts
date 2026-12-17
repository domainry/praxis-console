import { isConsolePageVisible } from "./pageVisibility"
import { useCallback, useEffect, useMemo, useState } from "react"

import type { IdentitySession } from "../auth-client"
import type { ConsoleModuleRoute, ConsoleSourceModule } from "./contracts"
import { fetchModuleCatalog, ModuleCatalogError } from "./transport"
import { reportConsoleObservation } from "../monitoring"

export type AuthorizedModuleRoute = { module: ConsoleSourceModule; route: ConsoleModuleRoute }

export function authorizedModuleRoutes(modules: ConsoleSourceModule[], capabilities: Set<string>): Map<string, AuthorizedModuleRoute> {
  const values = new Map<string, AuthorizedModuleRoute>()
  for (const module of modules) {
    for (const route of module.routes) {
      if (!isConsolePageVisible(route.path)) continue
      if (route.required_capabilities.every((capability) => capabilities.has(capability))) values.set(route.path, { module, route })
    }
  }
  return values
}

export function useSourceModules(session: IdentitySession) {
  const [result, setResult] = useState<{ session: IdentitySession; status: "ready" | "failed"; reference?: string; modules: ConsoleSourceModule[] }>()
  const [attempt, setAttempt] = useState(0)
  const retry = useCallback(() => {
    setResult(undefined)
    setAttempt((previous) => previous + 1)
  }, [])
  const state = result?.session === session ? result : { status: "loading" as const, modules: [] }
  const capabilities = useMemo(() => new Set((session.permissions ?? []).map((permission) => permission.split(";", 1)[0])), [session.permissions])

  useEffect(() => {
    let active = true
    void fetchModuleCatalog(session)
      .then((catalog) => {
        void reportConsoleObservation(session, "module_catalog", "succeeded")
        if (active) setResult({ session, status: "ready", modules: catalog.modules })
      })
      .catch((error: unknown) => {
        void reportConsoleObservation(session, "module_catalog", "failed")
        const reference = error instanceof ModuleCatalogError
          ? [error.message, `HTTP ${error.status}`, error.requestID].filter(Boolean).join(" · ")
          : error instanceof Error && error.message === "console.module_catalog_invalid"
            ? "console.module_catalog_invalid" : "console.module_catalog_unavailable"
        if (active) setResult({ session, status: "failed", reference, modules: [] })
      })
    return () => { active = false }
  }, [session, attempt])

  const routes = useMemo(() => {
    return authorizedModuleRoutes(state.modules, capabilities)
  }, [capabilities, state.modules])

  return { status: state.status, reference: state.status === "failed" ? state.reference : undefined, modules: state.modules, capabilities, routes, retry }
}
