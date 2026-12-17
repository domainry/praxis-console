import { navigatePageTabs } from "../components/navigatePageTabs"
import { keyLabels, keyPages, signingKeys } from "./keyManagement"
import { delivery, listOwnWorkspaces } from "../pages/projectDelivery"
import { ProjectPage } from "../pages/ProjectPage"
import { projectAdmin, workflowTitle } from "../pages/projectRoutes"
import {rotationVerifier} from "./rotation"
import { testSSO } from "./ssoTest"
import { authorizeGitHub } from "./github"
import { connectionProvisioner, routeGrantIssuer } from "../project-client"
import { createPortal } from "react-dom"
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react"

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

type QuotaSlot = {
  actions: HTMLDivElement
  history: HTMLDivElement | null
  openHistory: () => void
}

export function SourceModulePage({ page, module, route, routes, session, locale, quotaActions, keySubject }: {
  keySubject?: string
  quotaActions?: (slot: QuotaSlot) => ReactNode
  page?: string
  routes: Map<string, AuthorizedModuleRoute>
  module: ConsoleSourceModule
  route: ConsoleModuleRoute
  session: IdentitySession
  locale: SupportedLocale
}) {
  const [keySlot, setKeySlot] = useState<HTMLDivElement | null>(null)
  const [quotaSlot, setQuotaSlot] = useState<QuotaSlot | null>(null)
  const hasQuotaActions = !!quotaActions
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
  const modules = useMemo(() => Array.from(new Set([...routes.values()].map(r => r.module))), [routes])
  const [task,setTask] = useState<{entry:string; target?:string; users?:string[]}>()
  const dirty = useRef(false)
  const [reload,refresh] = useState(0)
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
      const provisionSecretGrant = secretRoute && connectionProvisioner(
        module.owner_service, route.path, capabilities,
        input => sourceModuleRequest(session, secretRoute.module, input, lifetime.signal),
      )
      const host: SourceModuleHost = Object.freeze({
        locale,
        ...(module.owner_service === "praxis-llm-guard" ? {
          securityPages: ["/guard/policies", "/guard/detectors", "/guard/reviews", "/models/routes", "/usage/tenant", "/plugins", "/code/tool-policy"].filter(path => routes.has(path)),
        } : {}),
        ...(["praxis-llm-gateway","praxis-llm-usage"].includes(module.owner_service) ? {
          modelSession: JSON.stringify([session.tenant_id,session.user.id]),
          availablePages: ["/models/routes","/models/connections","/models/pricing","/usage/tenant","/usage/policies"].filter(path=>routes.has(path)),
          initialTab: new URLSearchParams(window.location.hash.split("?")[1]).get("tab"),
          openModelPage(path:string, tab?:string) {
            if (active && routes.has(path) && ["/models/routes","/models/connections","/models/pricing","/usage/tenant","/usage/policies"].includes(path))
              window.location.hash = path.slice(1) + (tab ? "?tab="+encodeURIComponent(tab) : "")
          },
        } : {}),
        ...(route.path === "/service-accounts" && routes.has("/" + signingKeys) ? {
          openSigningKeys(subjectId: string) {
            if (active && subjectId) window.location.hash = signingKeys + "?subject=" + encodeURIComponent(subjectId)
          },
        } : {}),
        ...(page && keyPages.includes(page) ? {
          keyManagement: {
            title: keyLabels[locale].title, tabs: setKeySlot,
            subjectId: page === signingKeys ? keySubject : undefined,
            clearSubject() { if (active) window.location.hash = signingKeys },
          },
        } : {}),
        ...(hasQuotaActions && module.owner_service === "praxis-llm-usage" && page === "usage/me"
          ? { quotaActionsRef: setQuotaSlot } : {}),
        ...(module.owner_service==="praxis-llm-usage" && page==="company/quota"?{openTopups:true}:{}),
        ...(module.owner_service==="praxis-control" ? {
          ...(route.path === "/code/resources" ? {
            templatesAvailable: routes.has("/code/environments"),
            selectResourceTab: (templates: boolean) => { window.location.hash = templates ? "engineering/templates" : "code/resources" },
          } : {}),
          view: page==="engineering/templates"?"blueprints":page==="code/environments"?"environments":undefined,
        }:{}),
        ...(projectAdmin(capabilities) && routes.has("/code/repositories") &&
          (module.owner_service === "praxis-identity" && ["/members","/organizations"].includes(route.path) ||
           module.owner_service === "praxis-control" && route.path === "/code/repositories") ? {
          openWorkflow(kind:string,target?:string,users?:string[]) {
            const entry = workflowTitle(route.path,kind)
            if (active && entry && (target || ["join","batch","records"].includes(kind))) {
              dirty.current = false
              setTask({entry,target,users})
            }
          },
        } : {}),
        ...((module.owner_service === "praxis-control" || module.owner_service === "praxis-plugins") ? {userId: session.user.id} : {}),
        choices: route.path==="/identity/resource-delegations"&&capabilities.has("code.workspaces.read") ? {
          async workspaces(cancel:AbortSignal) {
            const api=delivery(session,modules,AbortSignal.any([lifetime.signal,cancel]),true)
            const rows=await listOwnWorkspaces(api)
            return rows.filter(w=>w.status!=="deleting").map((w,index)=>({value:w.workspaceId,label:w.spec.displayName||"工作区 "+(index+1)}))
          },
        } : choiceDirectory(session, locale, page === "engineering/templates" ? "/code/environments" : route.path, routes, capabilities, lifetime.signal),
        hasCapability: (candidate: string) => capabilities.has(candidate),
        ...(module.owner_service === "praxis-identity" && route.path === "/sso" && capabilities.has("auth.providers.setup_check") ? {
          testSSO: (provider:string,domain:string,signal:AbortSignal) => testSSO(session,provider,domain,AbortSignal.any([signal,lifetime.signal])),
        } : {}),
        ...(module.owner_service==="praxis-secret" && route.path==="/secrets/tenant" && capabilities.has("secret.tenant.manage")?{verifyRotation:rotationVerifier(session,routes,capabilities,lifetime.signal)}:{}),
        provisionSecretGrant,
        ...(module.owner_service==="praxis-control" && route.path==="/code/repositories" ? {
          authorizeReview: (id:string) => authorizeGitHub(id,lifetime.signal,true),
        } : {}),
        ...(secretRoute && provisionSecretGrant && module.owner_service==="praxis-control" ? {
          githubClientId: async () => {
            const res = await sourceModuleRequest(session,secretRoute.module,{audience:"praxis-secret",path:"/api/secret-management/v1/tenant-secrets?limit=1"},lifetime.signal)
            const id = res.ok && res.headers.get("Praxis-GitHub-Client-ID")
            return typeof id==="string" && /^[a-zA-Z0-9_-]{4,80}$/.test(id) ? id : ""
          },
          authorizeGitHub: (id:string) => authorizeGitHub(id,lifetime.signal),
        } : {}),
        issueRouteGrant: secretRoute && routeGrantIssuer(
          module.owner_service, route.path, capabilities,
          input => sourceModuleRequest(session, secretRoute.module, input, lifetime.signal),
        ),
        request: async (input) => {
          const path = input.path.split("?")[0]
          const report = (key: Parameters<typeof shellMessage>[1], status?: number, requestID?: string, auth = false) => {
            if (!active || input.init?.signal?.aborted || (!auth && input.errorPresentation === "inline")) return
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
  }, [hasQuotaActions, keySubject, page, reload, assurance.request, capabilities, locale, module, route, routes, session])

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
    {task && !problem?.auth && <div className="project-workflow">
      <ProjectPage {...task} onAccountChanged={() => {dirty.current=true}} modules={modules} session={session} onBack={() => {
        setTask(undefined)
        if (dirty.current) refresh(n => n+1)
      }}/>
    </div>}
    {keySlot && createPortal(
      <div role="tablist" data-praxis-tabs aria-label={keyLabels[locale].title} onKeyDown={navigatePageTabs}>
        {keyPages.map((key, i) => routes.has("/" + key) && (
          <Button unstyled type="button" role="tab" key={key} aria-selected={key === page} tabIndex={key === page ? 0 : -1}
            onClick={() => { if (key !== page) window.location.hash = key }}>
            {keyLabels[locale].tabs[i]}
          </Button>
        ))}
      </div>, keySlot)}
    {quotaSlot && quotaActions && createPortal(<div className="pj quota-actions">{quotaActions(quotaSlot)}</div>, quotaSlot.actions)}
    <div hidden={problem?.auth || !!task} style={task ? {display:"none"} : undefined} ref={container} onKeyDown={navigatePageTabs} className={state === "ready" ? "source-module-mount" : "source-module-mount is-pending"} />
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
