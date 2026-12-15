import { type KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { shellMessage, type ShellMessageKey } from "@/locales"
import type { ActionAssuranceRequest, IdentitySession } from "../auth-client"
import type { ConsoleModuleRoute, ConsoleSourceModule, MountedSourceModule, SourceModuleHost, SupportedLocale } from "./contracts"
import { choiceDirectory } from "./choiceDirectory"
import type { AuthorizedModuleRoute } from "./useSourceModules"
import { loadSourceModule } from "./loader"
import { ModuleAuthorizationError, requestIdentifier, sourceModuleRequest } from "./transport"
import { useActionAssuranceBroker } from "./ActionAssuranceBroker"
import { reportConsoleObservation } from "../monitoring"

function navigatePageTabs(event: KeyboardEvent<HTMLDivElement>) {
  const tab = event.target
  if (event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey ||
      !(tab instanceof HTMLButtonElement) || !tab.matches('[data-praxis-tabs] > [role="tab"]')) return
  const tabs = Array.from(tab.parentElement!.querySelectorAll<HTMLButtonElement>(':scope > [role="tab"]:not(:disabled)'))
  const index = tabs.indexOf(tab)
  if (index === -1) return
  let next: number
  switch (event.key) {
    case "ArrowLeft": next = (index + tabs.length - 1) % tabs.length; break
    case "ArrowRight": next = (index + 1) % tabs.length; break
    case "Home": next = 0; break
    case "End": next = tabs.length - 1; break
    default: return
  }
  event.preventDefault()
  tabs[next].focus()
  if (index !== next) tabs[next].click()
}

type PageFailure = { key: ShellMessageKey; code: string }

function pageFailure(error: unknown, mounting: boolean, entry: string): PageFailure {
  const code = error instanceof Error ? error.message : ""
  if (mounting) return { key: "module.mountFailed", code: code === "console.module_mount_invalid" ? code : "console.module_mount_failed" }
  switch (code) {
    case "console.module_integrity_or_network_failed": {
      const path = new URL(entry, window.location.origin).href
      const timing = performance.getEntriesByName?.(path, "resource").at(-1) as PerformanceResourceTiming | undefined
      const status = timing?.responseStatus
      const key = status === 404 ? "module.assetMissing" : status && status >= 500 ? "module.assetUnavailable" : "module.assetRejected"
      return { key, code: status ? `${code} · HTTP ${status}` : code }
    }
    case "console.module_registration_timeout":
      return { key: "module.registrationTimeout", code }
    case "console.module_registration_invalid":
    case "console.module_registration_conflict":
      return { key: "module.registrationFailed", code }
    default:
      return { key: "module.failed", code: "console.module_load_failed" }
  }
}

export function SourceModulePage({ module, route, routes, session, locale }: {
  routes: Map<string, AuthorizedModuleRoute>
  module: ConsoleSourceModule
  route: ConsoleModuleRoute
  session: IdentitySession
  locale: SupportedLocale
}) {
  const container = useRef<HTMLDivElement>(null)
  const mounted = useRef<MountedSourceModule | undefined>(undefined)
  const moduleLifetime = useRef<AbortSignal>(undefined)
  const [problem, setProblem] = useState<{ message: string; auth: boolean; path: string }>()
  const [state, setState] = useState<"loading" | "ready" | PageFailure>("loading")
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
    let mounting = false
    setProblem(undefined)
    setState("loading")
    void loadSourceModule(module, (outcome) => {
      void reportConsoleObservation(session, "module_asset_load", outcome)
    }).then((registration) => {
      if (!active || !container.current) return
      mounting = true
      const secretRoute = routes.get("/secrets/tenant")
      const provisionSecretGrant = secretRoute && capabilities.has("secret.tenant.manage")
        ? async (input: {
          name: string
          kind: "provider_api_key" | "bearer_token" | "generic_credential"
          secretValue: string
          purpose: "native_model_provider" | "git_repository"
          connectionKey: string
          connectionRevision?: string
          routeKey?: string
          routeRevision?: string
          expiresInSeconds?: number
        }) => {
          const toBase64 = (value: string) => {
            const bytes = new TextEncoder().encode(value)
            let bin = ""
            bytes.forEach((b) => { bin += String.fromCharCode(b) })
            return btoa(bin)
          }
          const idem = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
          const createRes = await sourceModuleRequest(session, secretRoute.module, {
            audience: "praxis-secret",
            path: "/api/secret-management/v1/tenant/secrets",
            init: {
              method: "POST",
              headers: {
                Accept: "application/json",
                "Content-Type": "application/json",
                "Idempotency-Key": idem("auto-secret"),
              },
              body: JSON.stringify({
                name: input.name.slice(0, 160),
                kind: input.kind,
                secret_value: toBase64(input.secretValue),
              }),
            },
          }, lifetime.signal)
          const createdBody = await createRes.json().catch(() => ({})) as { secret_id?: string; error?: string }
          if (!createRes.ok || !createdBody.secret_id) {
            throw new Error(createdBody.error || `secret_create_failed_${createRes.status}`)
          }
          const secretId = createdBody.secret_id
          const grantRes = await sourceModuleRequest(session, secretRoute.module, {
            audience: "praxis-secret",
            path: `/api/secret-management/v1/tenant/secrets/${encodeURIComponent(secretId)}/use-grants`,
            init: {
              method: "POST",
              headers: {
                Accept: "application/json",
                "Content-Type": "application/json",
                "Idempotency-Key": idem("auto-grant"),
              },
              body: JSON.stringify({
                route_key: input.routeKey || input.connectionKey,
                route_revision: input.routeRevision || "v1",
                connection_key: input.connectionKey,
                connection_revision: input.connectionRevision || "v1",
                purpose: input.purpose,
                expires_in_seconds: Math.min(86400, Math.max(60, input.expiresInSeconds ?? 86400)),
              }),
            },
          }, lifetime.signal)
          const grantBody = await grantRes.json().catch(() => ({})) as { grant_id?: string; error?: string }
          if (!grantRes.ok || !grantBody.grant_id) {
            throw new Error(grantBody.error || `grant_issue_failed_${grantRes.status}`)
          }
          return { secretId, grantId: grantBody.grant_id }
        }
        : undefined
      const host: SourceModuleHost = Object.freeze({
        locale,
        choices: choiceDirectory(session, locale, route.path, routes, capabilities, lifetime.signal),
        hasCapability: (candidate: string) => capabilities.has(candidate),
        provisionSecretGrant,
        request: async (input) => {
          const path = input.path.split("?")[0]
          const report = (key: Parameters<typeof shellMessage>[1], status?: number, requestID?: string, auth = false) => {
            if (!active || input.init?.signal?.aborted) return
            const reference = [module.owner_service, status && `HTTP ${status}`,
              requestID && `${shellMessage(locale, "password.requestId")} ${requestID}`].filter(Boolean).join(" · ")
            setProblem(current => current?.auth && !auth ? current : {
              path, auth, message: `${shellMessage(locale, key)} ${reference}`,
            })
          }
          try {
            const response = await sourceModuleRequest(session, module, input, lifetime.signal)
            if (active && response.ok) {
              setProblem(current => current?.path === path ? undefined : current)
            } else if (module.module_key !== "praxis-monitoring") {
              const status = response.status
              const key = status === 401 ? "module.authBlocked" : status === 403 ? "module.apiDenied"
                : status === 429 ? "module.apiBusy" : status === 409 ? "module.conflict"
                : status === 400 || status === 422 ? "module.invalidInput" : status === 404 ? "module.notFound"
                : status >= 500 ? "module.apiDown" : undefined
              if (key) report(key, status, requestIdentifier(response), status === 401)
            }
            return response
          } catch (error) {
            if (error instanceof ModuleAuthorizationError) {
              report(error.status === 401 || error.status === 403 ? "module.authBlocked" : "module.authUnavailable",
                error.status, error.requestID, true)
            } else if (error instanceof TypeError) {
              report("module.network")
            }
            throw error
          }
        },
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
    }).catch((error: unknown) => {
      if (!active) return
      void reportConsoleObservation(session, "page_availability", "failed")
      setState(pageFailure(error, mounting, module.frontend_entry))
    })
    return () => {
      active = false
      lifetime.abort()
      mounted.current?.unmount()
      mounted.current = undefined
    }
  }, [assurance.request, capabilities, locale, module, route, routes, session])

  return <section className="source-module-boundary" aria-busy={state === "loading"}>
    {state === "loading" && <div className="source-module-state" role="status"><span className="loading-dot" />{shellMessage(locale, "module.loading")}</div>}
    {typeof state === "object" && <div className="source-module-state source-module-state-error" role="alert">
      <strong>{shellMessage(locale, state.key)}</strong>
      <code>{module.owner_service} · v{module.version} · {state.code}</code>
      <code>{module.frontend_entry}</code>
      {/* Browsers cache failed ES module imports for the lifetime of the document. */}
      <Button variant="outline" onClick={() => window.location.reload()}>{shellMessage(locale, "module.retry")}</Button>
    </div>}
    {problem && <div className={problem.auth ? "source-module-state source-module-state-error" : "error-banner"} role="alert">
      <span>{problem.message}</span>
      {problem.auth && <Button variant="outline" onClick={() => window.location.reload()}>{shellMessage(locale, "module.retry")}</Button>}
    </div>}
    <div hidden={problem?.auth} ref={container} onKeyDown={navigatePageTabs} className={state === "ready" ? "source-module-mount" : "source-module-mount is-pending"} />
    {assurance.dialog}
  </section>
}

export function SourceModuleCatalogState({ locale, reference, retry }: { locale: SupportedLocale; reference?: string; retry: () => void }) {
  return <section className="source-module-boundary">
    <div className={`source-module-state${reference ? " source-module-state-error" : ""}`} role={reference ? "alert" : "status"}>
      {!reference && <span className="loading-dot" />}
      {shellMessage(locale, reference ? "module.catalogFailed" : "module.loading")}
      {reference && <code>{reference}</code>}
      {reference && <Button variant="outline" onClick={retry}>{shellMessage(locale, "module.retry")}</Button>}
    </div>
  </section>
}
