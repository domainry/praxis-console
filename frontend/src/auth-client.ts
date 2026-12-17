import { readHTTPErrorResponse, type HTTPErrorResponse } from "./http-error"
import { clearSourceModuleSessions, resumeSourceModuleSession } from "./modules/transport"
import { reportConsoleObservation } from "./monitoring"

const API_ORIGIN = (import.meta.env.VITE_PRAXIS_API_ORIGIN ?? "").replace(/\/$/, "")

export type IdentitySession = {
  session_id: string
  tenant_id: string
  access_token: string
  expires_at?: string
  default_role: string
  roles?: IdentityRole[]
  permissions?: string[]
  must_change_password?: boolean
  tenant_memberships?: IdentityTenantMembership[]
  user: IdentityUser & { id: string }
}

type IdentityUser = { user_id: string; name?: string; email?: string }
export type IdentityRole = { role_id?: string; key: string; label?: string }
export type IdentityTenantMembership = {
  tenant_id: string
  user_id: string
  label: string
  default_role?: string
  role_keys?: string[]
}
type IdentitySessionResponse = Omit<IdentitySession, "user" | "roles" | "permissions"> & {
  user: IdentityUser
  roles?: IdentityRole[] | null
  permissions?: string[] | null
}

export type IdentityProvider = {
  key: string
  label: string
  type: string
  enabled: boolean
  priority?: string
  market?: string
}

export type IdentityProviderChallenge = {
  provider: string
  state: string
  type?: string
  purpose?: string
  status?: string
  auth_url?: string
  masked_destination?: string
  expires_at?: string
}

export type ActionAssuranceReceipt = {
  token: string
  expiresAt: number
}

type AuthenticationChallenge = {
  status: "challenge_required"
  challenge?: IdentityProviderChallenge
}

type AuthenticationTenantSelection = {
  status: "tenant_selection_required"
  tenant_memberships?: IdentityTenantMembership[]
  expires_at?: string
}

export class IdentityError extends Error {
  readonly status: number
  readonly code: string
  readonly requestID: string

  constructor(status: number, response: HTTPErrorResponse) {
    super("Identity request failed")
    this.name = "IdentityError"
    this.status = status
    this.code = response.code
    this.requestID = response.request_id
  }
}

export class IdentityChallengeRequired extends IdentityError {
  readonly challenge: IdentityProviderChallenge

  constructor(challenge: IdentityProviderChallenge) {
    super(401, {
      code: "auth.challenge_required",
      message: "Additional verification is required",
      params: { provider: challenge.provider },
      request_id: "",
    })
    this.name = "IdentityChallengeRequired"
    this.challenge = challenge
  }
}

export class IdentityTenantSelectionRequired extends Error {
  readonly memberships: IdentityTenantMembership[]
  readonly expiresAt: string

  constructor(memberships: IdentityTenantMembership[], expiresAt: string) {
    super("An organization must be selected")
    this.name = "IdentityTenantSelectionRequired"
    this.memberships = memberships
    this.expiresAt = expiresAt
  }
}

async function identityRequest(path: string, init: RequestInit): Promise<IdentitySession> {
  const payload = await identityPayload(path, init)
  const session = identitySessionFromResponse(payload)
  if (!session?.access_token || !session.tenant_id || !session.user?.user_id) {
    throw new IdentityError(502, {
      code: "identity.session_response_invalid",
      message: "Identity returned an invalid session",
      request_id: "",
    })
  }
  void reportConsoleObservation(session, "identity_dependency", "succeeded")
  return session
}

const CSRF_COOKIE_NAME = "praxis_console_csrf"
let cachedCSRFToken = ""

function readCSRFCookie(): string {
  if (typeof document === "undefined" || !document.cookie) return ""
  const prefix = `${CSRF_COOKIE_NAME}=`
  for (const part of document.cookie.split(";")) {
    const trimmed = part.trim()
    if (trimmed.startsWith(prefix)) {
      return decodeURIComponent(trimmed.slice(prefix.length))
    }
  }
  return ""
}

function currentCSRFToken(): string {
  return readCSRFCookie() || cachedCSRFToken
}

async function identityPayload(path: string, init: RequestInit, canRetry = true): Promise<unknown> {
  const csrf = currentCSRFToken()
  const response = await fetch(`${API_ORIGIN}/api/auth/${path}`, {
    ...init,
    credentials: "include",
    cache: "no-store",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      "X-Domainry-Product-Surface": "business_workspace",
      ...(csrf ? { "X-CSRF-Token": csrf } : {}),
      ...init.headers,
    },
  })
  const rotatedCSRF = response.headers.get("X-CSRF-Token")?.trim()
  if (rotatedCSRF) {
    cachedCSRFToken = rotatedCSRF
  }
  if (canRetry && path === "refresh" && response.status === 403 && csrf && readCSRFCookie() && readCSRFCookie() !== csrf) {
    return identityPayload(path, init, false)
  }
  if (!response.ok) {
    const failure = await readHTTPErrorResponse(response)
    throw new IdentityError(response.status, failure ?? {
      code: "frontend.http_error_response_invalid",
      message: `Identity request failed (${response.status})`,
      request_id: "",
    })
  }
  return response.json().catch(() => undefined)
}

function identitySessionFromResponse(payload: unknown): IdentitySession {
  const outcome = payload as AuthenticationChallenge
  if (outcome?.status === "challenge_required") {
    const challenge = outcome.challenge
    if (!challenge?.provider || !challenge.state) {
      throw new IdentityError(502, {
        code: "identity.challenge_response_invalid",
        message: "Identity returned an invalid verification challenge",
        request_id: "",
      })
    }
    throw new IdentityChallengeRequired(challenge)
  }
  const selection = payload as AuthenticationTenantSelection
  if (selection?.status === "tenant_selection_required") {
    const memberships = selection.tenant_memberships?.filter((membership) => (
      typeof membership.tenant_id === "string" && membership.tenant_id.trim() !== "" &&
      typeof membership.user_id === "string" && membership.user_id.trim() !== "" &&
      typeof membership.label === "string" && membership.label.trim() !== ""
    )) ?? []
    if (!memberships.length || !selection.expires_at) {
      throw new IdentityError(502, {
        code: "identity.tenant_selection_response_invalid",
        message: "Identity returned invalid organization candidates",
        request_id: "",
      })
    }
    throw new IdentityTenantSelectionRequired(memberships, selection.expires_at)
  }
  const raw = payload as IdentitySessionResponse
  if (!raw?.user) return raw as IdentitySession
  return {
    ...raw,
    roles: raw.roles ?? [],
    permissions: raw.permissions ?? [],
    user: { ...raw.user, id: raw.user.user_id },
  }
}

export type ActionAssuranceRequest = (path: "challenges" | "challenges/verify", body: Record<string, string>) => Promise<Response>

async function actionAssuranceResponse(response: Response): Promise<unknown> {
  if (!response.ok) {
    const failure = await readHTTPErrorResponse(response)
    throw new IdentityError(response.status, failure ?? { code: "identity.action_assurance_failed", message: "Action assurance failed", request_id: "" })
  }
  if (response.headers.get("Content-Type")?.split(";", 1)[0]?.trim().toLowerCase() !== "application/json") {
    throw invalidActionAssuranceResponse()
  }
  const declared = Number(response.headers.get("Content-Length"))
  if (Number.isFinite(declared) && declared > 32 * 1024) throw invalidActionAssuranceResponse()
  const text = await response.text()
  if (new TextEncoder().encode(text).byteLength > 32 * 1024) throw invalidActionAssuranceResponse()
  try { return JSON.parse(text) as unknown } catch { throw invalidActionAssuranceResponse() }
}

function parseActionAssuranceChallenge(value: unknown): IdentityProviderChallenge {
  const optional = ["type", "purpose", "status", "nonce", "auth_url", "masked_destination", "retry_at"]
  if (!record(value) || !exactOptionalKeys(value, ["provider", "state", "expires_at"], optional) ||
      !boundedIdentifier(value.provider) || !boundedOpaque(value.state, 16, 2048) || value.purpose !== "action_assurance" ||
      value.status !== "active" || "code" in value || "auth_url" in value || !validNearExpiry(value.expires_at, 11 * 60_000)) {
    throw invalidActionAssuranceResponse()
  }
  if ("masked_destination" in value && !boundedDisplayText(value.masked_destination, 256)) throw invalidActionAssuranceResponse()
  return {
    provider: value.provider, state: value.state, purpose: "action_assurance", status: "active", expires_at: value.expires_at,
    ...(typeof value.type === "string" ? { type: value.type } : {}),
    ...(typeof value.masked_destination === "string" ? { masked_destination: value.masked_destination } : {}),
  }
}

function parseActionAssuranceReceipt(value: unknown, session: IdentitySession): ActionAssuranceReceipt {
  if (!record(value) || !exactKeys(value, ["token", "tenant_id", "subject_id", "methods", "expires_at"]) ||
      value.tenant_id !== session.tenant_id || value.subject_id !== session.user.user_id || !boundedOpaque(value.token, 32, 16 * 1024) ||
      !Array.isArray(value.methods) || value.methods.length !== 1 || value.methods[0] !== "otp" || !validNearExpiry(value.expires_at, 3 * 60_000)) {
    throw invalidActionAssuranceResponse()
  }
  return { token: value.token, expiresAt: Date.parse(value.expires_at as string) }
}

function invalidActionAssuranceResponse(): IdentityError {
  return new IdentityError(502, { code: "identity.action_assurance_response_invalid", message: "Identity returned an invalid action assurance response", request_id: "" })
}

function record(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value) }
function exactKeys(value: Record<string, unknown>, expected: string[]): boolean { const keys = Object.keys(value).sort(); const sorted = [...expected].sort(); return keys.length === sorted.length && keys.every((key, index) => key === sorted[index]) }
function exactOptionalKeys(value: Record<string, unknown>, required: string[], optional: string[]): boolean { const keys = Object.keys(value); return required.every((key) => keys.includes(key)) && keys.every((key) => required.includes(key) || optional.includes(key)) }
function boundedIdentifier(value: unknown): value is string { return typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,190}$/.test(value) }
function boundedOpaque(value: unknown, minimum: number, maximum: number): value is string { return typeof value === "string" && value.length >= minimum && value.length <= maximum && !/[\u0000-\u001f\u007f]/.test(value) }
function boundedDisplayText(value: unknown, maximum: number): value is string { return typeof value === "string" && value.length <= maximum && !/[\u0000-\u001f\u007f<>]/.test(value) }
function validNearExpiry(value: unknown, maximumTTL: number): value is string { if (typeof value !== "string") return false; const expires = Date.parse(value); const now = Date.now(); return Number.isFinite(expires) && expires > now + 5_000 && expires <= now + maximumTTL }

export const authClient = {
  async discoverEnterpriseProviders(domain: string): Promise<IdentityProvider[]> {
    const payload = await identityPayload("providers/discover", {
      method: "POST",
      body: JSON.stringify({ enterprise_domain: domain }),
    })
    if (!Array.isArray(payload) || payload.length > 100 || !payload.every((value) =>
      record(value) && exactKeys(value, ["key", "label", "type", "enabled"]) &&
      typeof value.key === "string" && /^[a-z][a-z0-9_-]{1,63}$/.test(value.key) &&
      boundedDisplayText(value.label, 120) && value.label.trim().length > 0 &&
      (value.type === "oidc" || value.type === "saml") && value.enabled === true
    )) {
      throw new IdentityError(502, {
        code: "identity.providers_response_invalid",
        message: "Identity returned an invalid provider catalog",
        request_id: "",
      })
    }
    return payload
  },
  async startProvider(provider: string, returnURL: string, domain: string) {
    const payload = await identityPayload(`providers/${encodeURIComponent(provider)}/start`, {
      method: "POST",
      body: JSON.stringify({ return_url: returnURL, enterprise_domain: domain }),
    }) as IdentityProviderChallenge
    if (payload?.provider !== provider || !boundedOpaque(payload.state, 1, 2_048)) {
      throw new IdentityError(502, {
        code: "identity.provider_challenge_invalid",
        message: "Identity returned an invalid provider challenge",
        request_id: "",
      })
    }
    return payload
  },
  login(login: string, password: string) {
    return identityRequest("login", { method: "POST", body: JSON.stringify({ login, password }) })
  },
  verifyProvider(provider: string, state: string, code: string) {
    return identityRequest(`providers/${encodeURIComponent(provider)}/verify`, {
      method: "POST",
      body: JSON.stringify({ state, code }),
    })
  },
  exchangeAuthorizationCode(code: string, returnURL: string) {
    return identityRequest("code/exchange", {
      method: "POST",
      body: JSON.stringify({ code, return_url: returnURL }),
    })
  },
  refresh() {
    return identityRequest("refresh", { method: "POST", body: "{}" })
  },
  async selectTenant(tenantID: string, session?: IdentitySession) {
    const headers: Record<string, string> = {}
    if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`
    if (session) await clearSourceModuleSessions(session)
    try {
      return await identityRequest("session/tenant", {
        method: "POST",
        headers,
        body: JSON.stringify({ tenant_id: tenantID }),
      })
    } catch (cause) {
      if (session) resumeSourceModuleSession(session)
      throw cause
    }
  },
  changePassword(session: IdentitySession, currentPassword: string, newPassword: string) {
    const requestID = typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `${Date.now()}`
    return identityRequest("change-password", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        "X-Tenant-ID": session.tenant_id,
        "Idempotency-Key": `product-password-change-${requestID}`,
      },
      body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
    })
  },
  async beginActionAssurance(request: ActionAssuranceRequest) {
    return parseActionAssuranceChallenge(await actionAssuranceResponse(await request("challenges", {})))
  },
  async verifyActionAssurance(request: ActionAssuranceRequest, session: IdentitySession, challenge: IdentityProviderChallenge, code: string) {
    const normalized = code.trim()
    if (!boundedIdentifier(challenge.provider) || !boundedOpaque(challenge.state, 16, 2048) || !/^\d{6}$/.test(normalized)) throw invalidActionAssuranceResponse()
    return parseActionAssuranceReceipt(await actionAssuranceResponse(await request("challenges/verify", { provider: challenge.provider, state: challenge.state, code: normalized })), session)
  },
  async logout(session: IdentitySession | null) {
    const headers: Record<string, string> = {}
    if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`
    if (session?.tenant_id) headers["X-Tenant-ID"] = session.tenant_id
    await clearSourceModuleSessions(session)
    const csrf = currentCSRFToken()
    const response = await fetch(`${API_ORIGIN}/api/auth/logout`, {
      method: "POST",
      credentials: "include",
      cache: "no-store",
      keepalive: true,
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "X-Domainry-Product-Surface": "business_workspace",
        ...(csrf ? { "X-CSRF-Token": csrf } : {}),
        ...headers,
      },
      body: "{}",
    })
    cachedCSRFToken = ""
    if (!response.ok) {
      const failure = await readHTTPErrorResponse(response)
      throw new IdentityError(response.status, failure ?? {
        code: "frontend.http_error_response_invalid",
        message: `Identity sign-out failed (${response.status})`,
        request_id: "",
      })
    }
  },
}
