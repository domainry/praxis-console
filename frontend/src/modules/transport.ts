import type { IdentitySession } from "../auth-client"
import { reportConsoleObservation } from "../monitoring"
import {
  parseModuleCatalog,
  type ConsoleModuleAPIBinding,
  type ConsoleModuleCatalog,
  type ConsoleSourceModule,
  type SourceModuleBrokerRequest,
} from "./contracts"

const API_ORIGIN = (import.meta.env.VITE_PRAXIS_API_ORIGIN ?? "").replace(/\/$/, "")
const SHELL_ORIGIN = window.location.origin
const NativeHeaders = globalThis.Headers
const NativeURL = globalThis.URL
const NativeArrayBuffer = globalThis.ArrayBuffer
const NativeUint8Array = globalThis.Uint8Array
const NativeTextEncoder = globalThis.TextEncoder
const nativeHeaderSet = Headers.prototype.set
const nativeHeaderForEach = Headers.prototype.forEach
const nativeHeaderGet = Headers.prototype.get
const nativeFetch = globalThis.fetch.bind(globalThis)
const nativeResponseText = Response.prototype.text
const nativeEncodeURIComponent = globalThis.encodeURIComponent
const nativeJSONParse = JSON.parse
const nativeJSONStringify = JSON.stringify
const nativeDateNow = Date.now
const nativeDateParse = Date.parse
const nativeBtoa = globalThis.btoa.bind(globalThis)
const nativeAtob = globalThis.atob.bind(globalThis)
const nativeGetRandomValues = globalThis.crypto?.getRandomValues?.bind(globalThis.crypto)
const nativeDigest = globalThis.crypto?.subtle?.digest?.bind(globalThis.crypto.subtle)
const allowedModuleHeaders = new Set([
  "accept",
  "builder-task-id",
  "content-type",
  "expected-schema-hash",
  "idempotency-key",
  "if-match",
  "x-operation-confirmation",
  "x-operation-reason",
])
const targetSessions = new Map<string, TargetSession>()
type TargetSessionScope = Pick<TargetSession, "browserSessionPath" | "tenantID">
const pendingTargetSessions = new Map<string, TargetSessionScope & { request: Promise<TargetSession> }>()
const retiredShellSessions = new WeakSet<IdentitySession>()
let targetSessionGeneration = 0
let targetSessionCleanup: Promise<void> | undefined

type TargetSession = {
  accessToken: string
  expiresAt: number
  tenantID: string
  audience: string
  browserSessionPath: string
}

export class ModuleCatalogError extends Error {
  readonly status: number
  readonly requestID: string

  constructor(response: Response) {
    super("console.module_catalog_unavailable")
    this.status = response.status
    this.requestID = requestIdentifier(response)
  }
}

export async function fetchModuleCatalog(session: IdentitySession): Promise<ConsoleModuleCatalog> {
  const headers = new NativeHeaders()
  nativeHeaderSet.call(headers, "Accept", "application/json")
  nativeHeaderSet.call(headers, "Authorization", `Bearer ${session.access_token}`)
  const response = await nativeFetch(`${API_ORIGIN}/api/console/modules`, {
    method: "GET",
    headers,
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
  })
  if (!response.ok || mediaType(response) !== "application/json") throw new ModuleCatalogError(response)
  const declared = Number(nativeHeaderGet.call(response.headers, "Content-Length"))
  if (Number.isFinite(declared) && declared > 256 * 1024) throw new Error("console.module_catalog_invalid")
  const text = await nativeResponseText.call(response)
  if (new NativeTextEncoder().encode(text).byteLength > 256 * 1024) throw new Error("console.module_catalog_invalid")
  try {
    return parseModuleCatalog(nativeJSONParse(text) as unknown)
  } catch {
    throw new Error("console.module_catalog_invalid")
  }
}

// Keep the Identity credential inside the shell and send it only to the fixed approval endpoint.
export async function approveApplicationLogin(session: IdentitySession, request: string, decision?: "allow" | "deny"): Promise<Response> {
  const generation = targetSessionGeneration
  const target = await targetAccessSession(session, {
    audience: "praxis-identity",
    browser_session_path: "/api/identity/v1/auth",
    path_prefixes: ["/oauth2/"],
    methods: ["POST"],
  }, generation)
  assertTargetSessionGeneration(generation)
  if (retiredShellSessions.has(session)) throw new Error("console.module_session_cancelled")
  return nativeFetch("/oauth2/approve", {
    method: "POST", redirect: "error", cache: "no-store", credentials: "same-origin",
    headers: { Authorization: "Bearer " + target.accessToken, "Content-Type": "application/json" },
    body: nativeJSONStringify({ request, decision }),
  })
}

export async function sourceModuleRequest(
  session: IdentitySession,
  module: ConsoleSourceModule,
  input: SourceModuleBrokerRequest,
  lifetime?: AbortSignal,
): Promise<Response> {
  const binding = module.api_bindings.find((candidate) => candidate.audience === input.audience)
  const prepared = prepareModuleRequest(binding, input)
  if (lifetime) {
    prepared.signal = prepared.signal ? AbortSignal.any([prepared.signal, lifetime]) : lifetime
  }
  const generation = targetSessionGeneration
  const assertActive = () => {
    prepared.signal?.throwIfAborted()
    if (retiredShellSessions.has(session)) throw new Error("console.module_session_cancelled")
    assertTargetSessionGeneration(generation)
  }
  assertActive()
  if (targetSessionCleanup) await targetSessionCleanup
  assertActive()

  const target = await targetAccessSession(session, binding!, generation)
  assertActive()
  const response = await sendModuleRequest(prepared, target.accessToken)
  assertActive()
  if (response.status !== 401) return response

  const renewed = await renewTargetSession(session, binding!, generation)
  assertActive()
  const retried = await sendModuleRequest(prepared, renewed.accessToken)
  assertActive()
  return retried
}

export function clearSourceModuleSessions(shellSession?: IdentitySession | null): Promise<void> {
  if (shellSession) retiredShellSessions.add(shellSession)
  targetSessionGeneration += 1
  if (targetSessionCleanup) return targetSessionCleanup
  const sessionsByPath = new Map<string, TargetSessionScope>()
  targetSessions.forEach((session) => sessionsByPath.set(session.browserSessionPath, session))
  const pending = [...pendingTargetSessions.values()]
  pending.forEach((session) => sessionsByPath.set(session.browserSessionPath, session))
  targetSessions.clear()
  pendingTargetSessions.clear()
  targetSessionCleanup = Promise.allSettled(pending.map(({ request }) => request))
    .then(async () => {
      // The target refresh cookie is path-scoped. Let outstanding exchanges finish setting it first.
      await Promise.allSettled([...sessionsByPath.values()].map(logoutTargetSession))
    })
    .finally(() => { targetSessionCleanup = undefined })
  return targetSessionCleanup
}

export function resumeSourceModuleSession(shellSession: IdentitySession): void {
  retiredShellSessions.delete(shellSession)
}

function logoutTargetSession(session: TargetSessionScope): Promise<Response> {
  return nativeFetch(`${API_ORIGIN}${session.browserSessionPath}/logout`, {
    method: "POST",
    headers: targetJSONHeaders(),
    body: nativeJSONStringify({ tenant_id: session.tenantID }),
    cache: "no-store",
    credentials: "include",
    redirect: "error",
    referrerPolicy: "no-referrer",
    keepalive: true,
  })
}

function prepareModuleRequest(binding: ConsoleModuleAPIBinding | undefined, input: SourceModuleBrokerRequest) {
  const method = (input.init?.method ?? "GET").toUpperCase()
  if (!binding || !binding.methods.some((candidate) => candidate === method)) throw new Error("console.module_request_denied")
  if (typeof input.path !== "string" || input.path.length > 4096 || /[\\\u0000\r\n#]/.test(input.path) || /%(?:25|2e|2f|5c)/i.test(input.path)) {
    throw new Error("console.module_request_denied")
  }
  const target = new NativeURL(input.path, SHELL_ORIGIN)
  if (target.origin !== SHELL_ORIGIN || target.username || target.password || !binding.path_prefixes.some((prefix) => target.pathname.startsWith(prefix))) {
    throw new Error("console.module_request_denied")
  }
  const configuredOrigin = new NativeURL(API_ORIGIN || SHELL_ORIGIN, SHELL_ORIGIN)
  if (configuredOrigin.origin !== SHELL_ORIGIN) throw new Error("console.module_request_denied")
  const sourceHeaders = new NativeHeaders(input.init?.headers)
  const body = input.init?.body
  let preparedBody: string | ArrayBuffer | undefined
  if (typeof body === "string") {
    if (new NativeTextEncoder().encode(body).byteLength > 128 * 1024) throw new Error("console.module_request_denied")
    preparedBody = body
  } else if (body != null) {
    if (binding.audience !== "praxis-plugins" || method !== "POST" ||
        target.pathname !== "/api/plugins-management/v1/packages/upload" ||
        nativeHeaderGet.call(sourceHeaders, "content-type") !== "application/zip" ||
        !(body instanceof NativeArrayBuffer)) throw new Error("console.module_request_denied")
    // Keep a bounded snapshot across the session exchange and any 401 retry.
    const bytes = new NativeUint8Array(body)
    if (!bytes.byteLength || bytes.byteLength > 20 * 1024 * 1024) throw new Error("console.module_request_denied")
    preparedBody = new NativeUint8Array(bytes).buffer
  }
  const headers = new NativeHeaders()
  let denied = false
  nativeHeaderForEach.call(sourceHeaders, (value: string, name: string) => {
    if (!allowedModuleHeaders.has(name.toLowerCase()) || /[\u0000\r\n]/.test(value)) {
      denied = true
      return
    }
    nativeHeaderSet.call(headers, name, value)
  })
  if (denied) throw new Error("console.module_request_denied")
  return {
    target: `${API_ORIGIN}${target.pathname}${target.search}`,
    method,
    headers,
    body: preparedBody,
    signal: input.init?.signal,
  }
}

async function sendModuleRequest(prepared: ReturnType<typeof prepareModuleRequest>, accessToken: string): Promise<Response> {
  const headers = new NativeHeaders(prepared.headers)
  nativeHeaderSet.call(headers, "Authorization", `Bearer ${accessToken}`)
  return nativeFetch(prepared.target, {
    method: prepared.method,
    headers,
    body: prepared.body,
    signal: prepared.signal,
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
  })
}

async function targetAccessSession(session: IdentitySession, binding: ConsoleModuleAPIBinding, generation: number): Promise<TargetSession> {
  const key = targetSessionKey(session, binding)
  const current = targetSessions.get(key)
  if (current && current.expiresAt > nativeDateNow() + 30_000) return current
  return serializeTargetSession(key, session, binding, async () => {
    const latest = targetSessions.get(key)
    if (latest && latest.expiresAt > nativeDateNow() + 30_000) return latest
    if (latest) {
      try {
        return await observeTargetIdentity(session, () => refreshTargetSession(key, session, binding, generation))
      } catch {
        assertTargetSessionGeneration(generation)
        targetSessions.delete(key)
      }
    }
    return observeTargetIdentity(session, () => authorizeTargetSession(key, session, binding, generation))
  })
}

async function renewTargetSession(session: IdentitySession, binding: ConsoleModuleAPIBinding, generation: number): Promise<TargetSession> {
  const key = targetSessionKey(session, binding)
  return serializeTargetSession(key, session, binding, async () => {
    try {
      return await observeTargetIdentity(session, () => refreshTargetSession(key, session, binding, generation))
    } catch {
      assertTargetSessionGeneration(generation)
      targetSessions.delete(key)
      return observeTargetIdentity(session, () => authorizeTargetSession(key, session, binding, generation))
    }
  })
}

async function observeTargetIdentity(session: IdentitySession, operation: () => Promise<TargetSession>): Promise<TargetSession> {
  try {
    const target = await operation()
    void reportConsoleObservation(session, "identity_dependency", "succeeded")
    return target
  } catch (cause) {
    void reportConsoleObservation(session, "identity_dependency", "failed")
    throw cause
  }
}

function serializeTargetSession(key: string, session: IdentitySession, binding: ConsoleModuleAPIBinding, operation: () => Promise<TargetSession>): Promise<TargetSession> {
  const pending = pendingTargetSessions.get(key)
  if (pending) return pending.request
  const current = { browserSessionPath: binding.browser_session_path, tenantID: session.tenant_id, request: operation() }
  pendingTargetSessions.set(key, current)
  void current.request.then(clear, clear)
  return current.request

  function clear() {
    if (pendingTargetSessions.get(key) === current) pendingTargetSessions.delete(key)
  }
}

async function authorizeTargetSession(key: string, session: IdentitySession, binding: ConsoleModuleAPIBinding, generation: number): Promise<TargetSession> {
  if (!nativeGetRandomValues || !nativeDigest) throw new Error("console.module_browser_crypto_unavailable")
  const verifier = randomBase64URL(32)
  const state = randomBase64URL(32)
  const challenge = base64URL(new Uint8Array(await nativeDigest("SHA-256", new NativeTextEncoder().encode(verifier))))
  assertTargetSessionGeneration(generation)
  const callbackURL = `${SHELL_ORIGIN}${binding.browser_session_path}/callback`
  const authorizationURL = `${API_ORIGIN}/api/auth/authorize?client_id=${nativeEncodeURIComponent(binding.audience)}` +
    `&redirect_uri=${nativeEncodeURIComponent(callbackURL)}&state=${nativeEncodeURIComponent(state)}` +
    `&code_challenge=${nativeEncodeURIComponent(challenge)}&code_challenge_method=S256`
  const authorization = await nativeFetch(authorizationURL, {
    method: "GET",
    cache: "no-store",
    credentials: "include",
    redirect: "follow",
    referrerPolicy: "no-referrer",
  })
  const code = authorizationCode(authorization, callbackURL, state)
  assertTargetSessionGeneration(generation)
  const exchange = await nativeFetch(`${API_ORIGIN}${binding.browser_session_path}/code/exchange`, {
    method: "POST",
    headers: targetJSONHeaders(),
    body: nativeJSONStringify({ tenant_id: session.tenant_id, code, return_url: callbackURL, code_verifier: verifier }),
    cache: "no-store",
    credentials: "include",
    redirect: "error",
    referrerPolicy: "no-referrer",
  })
  const target = await parseTargetSession(exchange, session.tenant_id, binding)
  assertTargetSessionGeneration(generation)
  targetSessions.set(key, target)
  return target
}

async function refreshTargetSession(key: string, session: IdentitySession, binding: ConsoleModuleAPIBinding, generation: number): Promise<TargetSession> {
  const response = await nativeFetch(`${API_ORIGIN}${binding.browser_session_path}/refresh`, {
    method: "POST",
    headers: targetJSONHeaders(),
    body: nativeJSONStringify({ tenant_id: session.tenant_id }),
    cache: "no-store",
    credentials: "include",
    redirect: "error",
    referrerPolicy: "no-referrer",
  })
  const target = await parseTargetSession(response, session.tenant_id, binding)
  assertTargetSessionGeneration(generation)
  targetSessions.set(key, target)
  return target
}

function assertTargetSessionGeneration(generation: number): void {
  if (generation !== targetSessionGeneration) throw new Error("console.module_session_cancelled")
}

export class ModuleAuthorizationError extends Error {
  readonly status: number
  readonly requestID: string

  constructor(code: string, response: Response) {
    super(code)
    this.status = response.status
    this.requestID = requestIdentifier(response)
  }
}

export function requestIdentifier(response: Response): string {
  const value = nativeHeaderGet.call(response.headers, "X-Request-ID") ?? ""
  return /^[a-z0-9_.:-]{1,128}$/i.test(value) ? value : ""
}

function authorizationCode(response: Response, callbackURL: string, expectedState: string): string {
  if (response.status !== 204 || !response.url) throw new ModuleAuthorizationError("console.module_authorization_failed", response)
  const expected = new NativeURL(callbackURL)
  const returned = new NativeURL(response.url)
  const code = returned.searchParams.getAll("code")
  const state = returned.searchParams.getAll("state")
  if (returned.origin !== expected.origin || returned.pathname !== expected.pathname || returned.hash ||
      [...returned.searchParams.keys()].length !== 2 || code.length !== 1 || state.length !== 1 || state[0] !== expectedState ||
      !boundedOpaque(code[0], 1, 2048) || !boundedOpaque(state[0], 1, 512)) {
    throw new ModuleAuthorizationError("console.module_authorization_failed", response)
  }
  return code[0]
}

async function parseTargetSession(response: Response, tenantID: string, binding: ConsoleModuleAPIBinding): Promise<TargetSession> {
  if (!response.ok || mediaType(response) !== "application/json") throw new ModuleAuthorizationError("console.module_session_failed", response)
  const declared = Number(nativeHeaderGet.call(response.headers, "Content-Length"))
  if (Number.isFinite(declared) && declared > 128 * 1024) throw new Error("console.module_session_invalid")
  const text = await nativeResponseText.call(response)
  if (new NativeTextEncoder().encode(text).byteLength > 128 * 1024) throw new Error("console.module_session_invalid")
  let value: unknown
  try {
    value = nativeJSONParse(text) as unknown
  } catch {
    throw new Error("console.module_session_invalid")
  }
  if (!record(value) || value.tenant_id !== tenantID || !boundedOpaque(value.access_token, 32, 16 * 1024) ||
      !boundedOpaque(value.session_id, 1, 512) || typeof value.expires_at !== "string") {
    throw new Error("console.module_session_invalid")
  }
  const expiresAt = nativeDateParse(value.expires_at)
  if (!Number.isFinite(expiresAt) || expiresAt <= nativeDateNow() + 5_000) throw new Error("console.module_session_invalid")
  validateTargetToken(value.access_token, tenantID, binding.audience)
  return {
    accessToken: value.access_token,
    expiresAt,
    tenantID,
    audience: binding.audience,
    browserSessionPath: binding.browser_session_path,
  }
}

function validateTargetToken(token: string, tenantID: string, audience: string): void {
  const parts = token.split(".")
  if (parts.length !== 3 || !parts.every((part) => /^[A-Za-z0-9_-]+$/.test(part))) throw new Error("console.module_session_invalid")
  let claims: unknown
  try {
    const normalized = parts[1].replace(/-/g, "+").replace(/_/g, "/")
    const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4)
    claims = nativeJSONParse(nativeAtob(padded)) as unknown
  } catch {
    throw new Error("console.module_session_invalid")
  }
  if (!record(claims) || claims.aud !== audience || claims.tenant_id !== tenantID ||
      typeof claims.exp !== "number" || !Number.isSafeInteger(claims.exp) || claims.exp * 1000 <= nativeDateNow() + 5_000) {
    throw new Error("console.module_session_invalid")
  }
}

function targetSessionKey(session: IdentitySession, binding: ConsoleModuleAPIBinding): string {
  if (!boundedOpaque(session.session_id, 1, 512) || !boundedOpaque(session.tenant_id, 1, 255)) throw new Error("console.module_session_invalid")
  return `${session.session_id}\u0000${session.tenant_id}\u0000${binding.audience}`
}

function targetJSONHeaders(): Headers {
  const headers = new NativeHeaders()
  nativeHeaderSet.call(headers, "Accept", "application/json")
  nativeHeaderSet.call(headers, "Content-Type", "application/json")
  return headers
}

function randomBase64URL(size: number): string {
  const value = new Uint8Array(size)
  nativeGetRandomValues!(value)
  return base64URL(value)
}

function base64URL(value: Uint8Array): string {
  let binary = ""
  value.forEach((byte) => { binary += String.fromCharCode(byte) })
  return nativeBtoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

function boundedOpaque(value: unknown, minimum: number, maximum: number): value is string {
  return typeof value === "string" && value.length >= minimum && value.length <= maximum && value.trim() === value && !/[\u0000-\u0020\u007f]/.test(value)
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function mediaType(response: Response): string {
  return nativeHeaderGet.call(response.headers, "Content-Type")?.split(";", 1)[0]?.trim().toLowerCase() ?? ""
}

// Workflow commands stay on the authenticated Console origin, never in a source module.
export async function workflowRequest<T>(session: IdentitySession, command?: object, signal?: AbortSignal, summary=false): Promise<T> {
  const headers = new NativeHeaders()
  nativeHeaderSet.call(headers,"Accept","application/json")
  nativeHeaderSet.call(headers,"Authorization", "Bearer " + session.access_token)
  if (command) {
    nativeHeaderSet.call(headers, "Content-Type","application/json")
    nativeHeaderSet.call(headers, "Idempotency-Key",crypto.randomUUID())
  }
  const response = await nativeFetch(API_ORIGIN + "/api/console/workflows" + (summary?"?summary=pending":""),{
    method:command ? "POST" : "GET", headers, cache:"no-store",credentials:"omit",redirect:"error",
    body:command ? nativeJSONStringify(command) : undefined, signal
  })
  if (!response.ok) throw new Error(({
    400:"请核对流程、审批人和表单内容",403:"当前账号无权处理此事项",409:"记录已更新，请刷新后重试",412:"申请人与审批人冲突，请联系管理员调整节点",422:"未配置有效的直属上级，请联系管理员完善组织关系"
  } as Record<number,string>)[response.status] ?? "工作流服务暂不可用，请稍后重试")
  return nativeJSONParse(await nativeResponseText.call(response)) as T
}
