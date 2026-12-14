import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { shellMessage } from "@/locales"
import type { ActionAssuranceRequest, IdentitySession } from "../auth-client"
import type { ConsoleModuleRoute, ConsoleSourceModule, MountedSourceModule, SourceModuleHost, SupportedLocale } from "./contracts"
import { forgetSourceModule, loadSourceModule } from "./loader"
import { sourceModuleRequest } from "./transport"
import { useActionAssuranceBroker } from "./ActionAssuranceBroker"
import { reportConsoleObservation } from "../monitoring"

export function SourceModulePage({ module, route, session, locale }: {
  module: ConsoleSourceModule
  route: ConsoleModuleRoute
  session: IdentitySession
  locale: SupportedLocale
}) {
  const container = useRef<HTMLDivElement>(null)
  const mounted = useRef<MountedSourceModule | undefined>(undefined)
  const moduleLifetime = useRef<AbortSignal>(undefined)
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading")
  const capabilities = useMemo(() => new Set((session.permissions ?? []).map((permission) => permission.split(";", 1)[0])), [session.permissions])
  const assuranceTransport = useCallback<ActionAssuranceRequest>((path, body) => {
    const lifetime = moduleLifetime.current
    if (!lifetime || lifetime.aborted) return Promise.reject(new Error("console.module_session_cancelled"))
    return sourceModuleRequest(session, module, {
      audience: "praxis-identity",
      path: `/api/identity-management/v1/action-assurance/${path}`,
      init: { method: "POST", headers: { Accept: "application/json", "Content-Type": "application/json" }, body: JSON.stringify(body) },
    }, lifetime)
  }, [session, module])
  const assurance = useActionAssuranceBroker(session, locale, assuranceTransport)

  useEffect(() => {
    const lifetime = new AbortController()
    moduleLifetime.current = lifetime.signal
    let active = true
    let assetLoaded = false
    setState("loading")
    void loadSourceModule(module).then((registration) => {
      assetLoaded = true
      void reportConsoleObservation(session, "module_asset_load", "succeeded")
      if (!active || !container.current) return
      const host: SourceModuleHost = Object.freeze({
        locale,
        hasCapability: (candidate: string) => capabilities.has(candidate),
        request: (input) => sourceModuleRequest(session, module, input, lifetime.signal),
        requestActionAssurance: async () => {
          lifetime.signal.throwIfAborted()
          const receipt = await assurance.request()
          lifetime.signal.throwIfAborted()
          return receipt
        },
      })
      const value = registration.exports[route.export](container.current, host)
      if (!value || typeof value.unmount !== "function") throw new Error("console.module_mount_invalid")
      mounted.current = value
      setState("ready")
      void reportConsoleObservation(session, "page_availability", "succeeded")
    }).catch(() => {
      void reportConsoleObservation(session, assetLoaded ? "page_availability" : "module_asset_load", "failed")
      if (active) setState("failed")
    })
    return () => {
      active = false
      lifetime.abort()
      mounted.current?.unmount()
      mounted.current = undefined
    }
  }, [attempt, assurance.request, capabilities, locale, module, route, session])

  function retry() {
    forgetSourceModule(module)
    setAttempt((value) => value + 1)
  }

  return <section className="source-module-boundary" aria-busy={state === "loading"}>
    {state === "loading" && <div className="source-module-state" role="status"><span className="loading-dot" />{shellMessage(locale, "module.loading")}</div>}
    {state === "failed" && <div className="source-module-state source-module-state-error" role="alert"><strong>{shellMessage(locale, "module.failed")}</strong><Button variant="outline" onClick={retry}>{shellMessage(locale, "module.retry")}</Button></div>}
    <div ref={container} className={state === "ready" ? "source-module-mount" : "source-module-mount is-pending"} />
    {assurance.dialog}
  </section>
}

export function SourceModuleCatalogState({ locale, failed = false, retry }: { locale: SupportedLocale; failed?: boolean; retry: () => void }) {
  return <section className="source-module-boundary">
    <div className={`source-module-state${failed ? " source-module-state-error" : ""}`} role={failed ? "alert" : "status"}>
      {!failed && <span className="loading-dot" />}
      {shellMessage(locale, failed ? "module.catalogFailed" : "module.loading")}
      {failed && <Button variant="outline" onClick={retry}>{shellMessage(locale, "module.retry")}</Button>}
    </div>
  </section>
}
