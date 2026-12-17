import type { SourceModuleHost } from "./modules/contracts"
import { fetchModuleCatalog } from "./modules/transport"
import {
  consoleObservationKinds,
  reportConsoleObservation,
  type ConsoleObservationKind,
  type ConsoleObservationOutcome,
  type ConsoleObservationSession,
} from "./monitoring"

export {
  consoleObservationKinds,
  fetchModuleCatalog,
  reportConsoleObservation,
  type ConsoleObservationKind,
  type ConsoleObservationOutcome,
  type ConsoleObservationSession,
}

export type {
  ConsoleModuleAPIBinding,
  ConsoleModuleCatalog,
  ConsoleModuleNavigation,
  ConsoleModuleRoute,
  ConsoleSourceModule,
} from "./modules/contracts"

export const consoleProjectClient = {
  fetchModuleCatalog,
  reportObservation: reportConsoleObservation,
} as const

const tenantSecrets = "/api/secret-management/v1/tenant-secrets"

async function post(request: SourceModuleHost["request"], path: string, body: Record<string, string | number | boolean>, field: "secret_id" | "grant_id", requestId?: string): Promise<string> {
  const response = await request({
    audience: "praxis-secret", path,
    init: {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json", "Idempotency-Key": requestId ?? crypto.randomUUID() },
      body: JSON.stringify(body),
    },
  })
  if (!response.ok) throw Object.assign(new Error("secret.provision_failed"), {status: response.status})
  const id = (await response.json())?.[field]
  if (typeof id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,190}$/.test(id)) throw new Error("secret.invalid_response")
  return id
}

export function routeGrantIssuer(
  owner: string, path: string, capabilities: ReadonlySet<string>, request: SourceModuleHost["request"],
): SourceModuleHost["issueRouteGrant"] {
  if (!capabilities.has("secret.tenant.manage")) return
  const git = owner === "praxis-control" && path === "/code/repositories" && capabilities.has("code.repository_bindings.manage")
  const model = owner === "praxis-llm-gateway" && (path === "/models/routes" || path === "/models/connections" && capabilities.has("model.pricing.manage")) &&
    capabilities.has("model.route.manage") && capabilities.has("model.connection.manage")
  if (!git && !model) return
  return async input => {
    if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,190}$/.test(input.secretId)) throw new Error("secret.invalid_id")
    return post(request, `${tenantSecrets}/${encodeURIComponent(input.secretId)}/use-grants`, {
      route_key: input.routeKey, route_revision: input.routeRevision,
      connection_key: input.connectionKey, connection_revision: input.connectionRevision,
      purpose: git ? "git_repository" : "native_model_provider", expires_in_seconds: 86400, auto_renew: true,
    }, "grant_id", input.requestId)
  }
}

export function connectionProvisioner(
  owner: string, path: string, capabilities: ReadonlySet<string>, request: SourceModuleHost["request"],
): SourceModuleHost["provisionSecretGrant"] {
  if (!capabilities.has("secret.tenant.manage")) return
  const git = owner === "praxis-control" && path === "/code/repositories" && capabilities.has("code.repository_connections.manage")
  const model = owner === "praxis-llm-gateway" && path === "/models/connections" && capabilities.has("model.connection.manage")
  if (!git && !model) return

  return async input => {
    if (git ? input.purpose !== "git_discovery" || input.kind !== "bearer_token"
            : input.purpose !== "model_discovery" || input.kind !== "provider_api_key") {
      throw new Error("secret.invalid_purpose")
    }
    let secretId = input.savedSecretId
    if (secretId === undefined) {
      const bytes = new TextEncoder().encode(input.secretValue)
      if (input.githubOAuth ? (!git || bytes.length > 0) : (!bytes.length || bytes.length > 48 * 1024)) throw new Error("secret.invalid_value")
      secretId = await post(request, tenantSecrets, {
        name: input.name.slice(0, 160), kind: input.kind, ...(input.githubOAuth ?
          {github_code:input.githubOAuth.code,github_verifier:input.githubOAuth.verifier} :
          {secret_value:btoa(String.fromCharCode(...bytes))}),
      }, "secret_id", input.setupId && "secret-" + input.setupId)
      input.onSecretCreated?.(secretId)
    } else if (!input.setupId || !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,190}$/.test(secretId)) {
      throw new Error("secret.invalid_id")
    }
    const grantId = await post(request, `${tenantSecrets}/${encodeURIComponent(secretId)}/use-grants`, {
      route_key: input.routeKey || input.connectionKey,
      route_revision: input.routeRevision || "v1",
      connection_key: input.connectionKey,
      connection_revision: input.connectionRevision || "v1",
      purpose: input.purpose, auto_renew:true,
      expires_in_seconds: Math.min(86400, Math.max(60, input.expiresInSeconds ?? 86400)),
    }, "grant_id", input.setupId && "grant-" + input.setupId)
    return { secretId, grantId }
  }
}
