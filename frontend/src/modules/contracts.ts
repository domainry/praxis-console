export const supportedLocales = ["en-US", "zh-CN", "ja-JP"] as const
export type SupportedLocale = typeof supportedLocales[number]

export type ConsoleModuleCatalog = {
  schema: "praxis-console-module-catalog-v1"
  revision: string
  shell_contract: "praxis-console-shell-v1"
  modules: ConsoleSourceModule[]
}

export type ConsoleSourceModule = {
  module_key: string
  owner_service: string
  version: string
  shell_contract_version: "praxis-console-shell-v1"
  frontend_entry: string
  content_digest_sha256: string
  integrity: string
  routes: ConsoleModuleRoute[]
  navigation: ConsoleModuleNavigation[]
  api_bindings: ConsoleModuleAPIBinding[]
  locales: SupportedLocale[]
  minimum_console_version: string
}

export type ConsoleModuleRoute = {
  path: string
  export: string
  required_capabilities: string[]
}

export type ConsoleModuleNavigation = {
  group: string
  key: string
  route: string
  icon: string
  labels: Record<SupportedLocale, string>
  required_capabilities: string[]
}

export type ConsoleModuleAPIBinding = {
  audience: string
  path_prefixes: string[]
  methods: Array<"GET" | "POST" | "PUT" | "PATCH" | "DELETE">
  browser_session_path: string
}

export type SourceModuleBrokerRequest = {
  audience: string
  path: string
  /** The calling dialog presents request failures. Authentication stays global. */
  errorPresentation?: "inline"
  init?: RequestInit
}

export type Choice = { value: string; label: string; detail?: string; parent?: string; meta?: Record<string, string> }
export type ChoiceSource = (signal: AbortSignal, parent?: string) => Promise<Choice[]>
export type ChoiceReader = Pick<SourceModuleHost, "locale" | "request" | "hasCapability"> & { userId: string }

export type ProvisionSecretGrantInput = {
  name: string
  kind: "provider_api_key" | "bearer_token" | "generic_credential"
  setupId?: string;
  savedSecretId?: string;
  onSecretCreated?: (secretId: string) => void;
  githubOAuth?:{code:string;verifier:string};
  secretValue: string
  purpose: "model_discovery" | "git_discovery"
  connectionKey: string
  connectionRevision?: string
  routeKey?: string
  routeRevision?: string
  expiresInSeconds?: number
}

export type SourceModuleHost = {
  availablePages?: string[]
  modelSession?: string
  initialTab?: string | null
  openModelPage?(path:string, tab?:string):void
  openSigningKeys?(subjectId: string): void
  keyManagement?: { title: string; tabs(node: HTMLDivElement | null): void; subjectId?: string; clearSubject(): void }
  userId?: string
  choices?: Partial<Record<string, ChoiceSource>>
  locale: SupportedLocale
  testSSO?(provider:string,domain:string,signal:AbortSignal): Promise<{userId:string,email:string,role:string}>
  verifyRotation?(kind:"git"|"model",connection:string,secret:string,grant:string,signal:AbortSignal):Promise<void>
  hasCapability(capability: string): boolean
  request(input: SourceModuleBrokerRequest): Promise<Response>
  requestActionAssurance(): Promise<string>
  issueRouteGrant?(input: {
    secretId: string; connectionKey: string; connectionRevision: string; routeKey: string; routeRevision: string; requestId?: string;
  }): Promise<string>;
  githubClientId?():Promise<string>;
  authorizeReview?(clientId:string):Promise<{code:string;verifier:string}>;
  authorizeGitHub?(clientId:string):Promise<{code:string;verifier:string}>;
  provisionSecretGrant?(input: ProvisionSecretGrantInput): Promise<{ secretId: string; grantId: string }>
}

export type MountedSourceModule = { unmount(): void }
export type SourceModuleMount = (container: HTMLElement, host: SourceModuleHost) => MountedSourceModule

export type SourceModuleRegistration = {
  provideChoices?(reader: ChoiceReader, kind: string, signal: AbortSignal, parent?: string): Promise<Choice[]>
  moduleKey: string
  ownerService: string
  version: string
  exports: Record<string, SourceModuleMount>
}

const identifier = /^[a-z][a-z0-9-]{1,63}$/
const version = /^[0-9]+\.[0-9]+\.[0-9]+$/
const revision = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/
const capability = /^[a-z][a-z0-9_.:-]{0,127}$/
const digest = /^[a-f0-9]{64}$/
const integrity = /^sha256-[A-Za-z0-9+/]{43}=$/
const exported = /^[A-Za-z_$][A-Za-z0-9_$]{0,127}$/
const navigationGroups = new Set(["identity", "resources", "development", "security", "overview"])
const navigationIcons = new Set(["key-round", "cpu", "receipt-text", "shield-check", "activity", "server", "network", "users", "bot", "fingerprint", "lock-keyhole", "laptop-key", "workflow", "boxes", "search"])
const reservedShellRoutes = new Set(["/overview"])
const consoleVersion = "1.0.0"

export function parseModuleCatalog(value: unknown): ConsoleModuleCatalog {
  if (!record(value) || !exactKeys(value, ["schema", "revision", "shell_contract", "modules"]) ||
      value.schema !== "praxis-console-module-catalog-v1" || value.shell_contract !== "praxis-console-shell-v1" ||
      !revision.test(String(value.revision)) || !Array.isArray(value.modules) || value.modules.length > 64) invalid()
  const modules = value.modules.map(parseModule)
  unique(modules.map((item) => item.module_key))
  unique(modules.flatMap((item) => item.routes.map((route) => route.path)))
  unique(modules.flatMap((item) => item.navigation.map((navigation) => navigation.key)))
  return { schema: value.schema, revision: value.revision as string, shell_contract: value.shell_contract, modules }
}

function parseModule(value: unknown): ConsoleSourceModule {
  if (!record(value) || !exactKeys(value, [
    "module_key", "owner_service", "version", "shell_contract_version", "frontend_entry", "content_digest_sha256",
    "integrity", "routes", "navigation", "api_bindings", "locales", "minimum_console_version",
  ]) || !identifier.test(String(value.module_key)) || !identifier.test(String(value.owner_service)) ||
      !version.test(String(value.version)) || value.shell_contract_version !== "praxis-console-shell-v1" ||
      !rootPath(value.frontend_entry) || !String(value.frontend_entry).endsWith(".js") || !digest.test(String(value.content_digest_sha256)) ||
      !integrity.test(String(value.integrity)) || !Array.isArray(value.routes) || value.routes.length < 1 || value.routes.length > 32 ||
      !Array.isArray(value.navigation) || value.navigation.length < 1 || value.navigation.length > 32 ||
      !Array.isArray(value.api_bindings) || value.api_bindings.length < 1 || value.api_bindings.length > 16 ||
      !Array.isArray(value.locales) || !version.test(String(value.minimum_console_version)) ||
      compareVersions(value.minimum_console_version as string, consoleVersion) > 0) invalid()
  const moduleKey = value.module_key as string
  const moduleVersion = value.version as string
  if (!String(value.frontend_entry).startsWith(`/praxis/modules/${moduleKey}/${moduleVersion}/`)) invalid()
  const expectedIntegrity = hexDigestToIntegrity(value.content_digest_sha256 as string)
  if (value.integrity !== expectedIntegrity) invalid()
  const routes = value.routes.map(parseRoute)
  const routesByPath = new Map(routes.map((route) => [route.path, route]))
  const navigation = value.navigation.map((item) => parseNavigation(item, routesByPath))
  const apiBindings = value.api_bindings.map(parseAPIBinding)
  unique(routes.map((route) => route.path))
  unique(navigation.map((item) => item.key))
  unique(apiBindings.map((item) => item.audience))
  const locales = value.locales as unknown[]
  if (locales.length !== 3 || supportedLocales.some((locale) => !locales.includes(locale))) invalid()
  return {
    module_key: moduleKey,
    owner_service: value.owner_service as string,
    version: moduleVersion,
    shell_contract_version: "praxis-console-shell-v1",
    frontend_entry: value.frontend_entry as string,
    content_digest_sha256: value.content_digest_sha256 as string,
    integrity: value.integrity as string,
    routes,
    navigation,
    api_bindings: apiBindings,
    locales: [...supportedLocales],
    minimum_console_version: value.minimum_console_version as string,
  }
}

function parseRoute(value: unknown): ConsoleModuleRoute {
  if (!record(value) || !exactKeys(value, ["path", "export", "required_capabilities"]) || !rootPath(value.path) ||
      reservedShellRoutes.has(String(value.path)) || !exported.test(String(value.export)) || !validCapabilities(value.required_capabilities)) invalid()
  return { path: value.path as string, export: value.export as string, required_capabilities: [...value.required_capabilities as string[]] }
}

function parseNavigation(value: unknown, routes: Map<string, ConsoleModuleRoute>): ConsoleModuleNavigation {
  if (!record(value) || !exactKeys(value, ["group", "key", "route", "icon", "labels", "required_capabilities"]) ||
      !navigationGroups.has(String(value.group)) || !identifier.test(String(value.key)) || !navigationIcons.has(String(value.icon)) ||
      !rootPath(value.route) || !routes.has(value.route as string) || !validCapabilities(value.required_capabilities) || !record(value.labels)) invalid()
  const route = routes.get(value.route as string)!
  if (!sameStrings(value.required_capabilities, route.required_capabilities)) invalid()
  const labels = value.labels as Record<string, unknown>
  if (!exactKeys(labels, [...supportedLocales]) || supportedLocales.some((locale) => !bounded(labels[locale], 1, 80) || /[<>&\u0000\r\n]/.test(labels[locale] as string))) invalid()
  return {
    group: value.group as string,
    key: value.key as string,
    route: value.route as string,
    icon: value.icon as string,
    labels: { "en-US": labels["en-US"] as string, "zh-CN": labels["zh-CN"] as string, "ja-JP": labels["ja-JP"] as string },
    required_capabilities: [...value.required_capabilities as string[]],
  }
}

function parseAPIBinding(value: unknown): ConsoleModuleAPIBinding {
  const allowedMethods = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"])
  if (!record(value) || !exactKeys(value, ["audience", "path_prefixes", "methods", "browser_session_path"]) || !identifier.test(String(value.audience)) ||
      !Array.isArray(value.path_prefixes) || value.path_prefixes.length < 1 || value.path_prefixes.length > 16 ||
      value.path_prefixes.some((prefix) => !rootPath(prefix) || !String(prefix).endsWith("/")) || !Array.isArray(value.methods) || value.methods.length < 1 ||
      value.methods.length > 8 || value.methods.some((method) => typeof method !== "string" || !allowedMethods.has(method)) ||
      !browserSessionPath(value.browser_session_path) || value.path_prefixes.some((prefix) => (
        String(value.browser_session_path).startsWith(String(prefix)) || String(prefix).startsWith(`${String(value.browser_session_path)}/`)
      ))) invalid()
  unique(value.path_prefixes as string[])
  unique(value.methods as string[])
  return {
    audience: value.audience as string,
    path_prefixes: [...value.path_prefixes as string[]],
    methods: [...value.methods] as ConsoleModuleAPIBinding["methods"],
    browser_session_path: value.browser_session_path as string,
  }
}

function validCapabilities(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= 64 && value.every((item) => typeof item === "string" && capability.test(item)) && new Set(value).size === value.length
}

function rootPath(value: unknown): value is string {
  return typeof value === "string" && value.length >= 2 && value.length <= 512 && value.startsWith("/") && !value.startsWith("//") && !value.includes("..") && !/[?#\\\u0000\r\n]/.test(value)
}

function browserSessionPath(value: unknown): value is string {
  return rootPath(value) && value.startsWith("/api/") && !value.endsWith("/") && !value.includes("%")
}

function hexDigestToIntegrity(value: string): string {
  const bytes = Uint8Array.from(value.match(/.{2}/g) ?? [], (item) => Number.parseInt(item, 16))
  let binary = ""
  bytes.forEach((byte) => { binary += String.fromCharCode(byte) })
  return `sha256-${btoa(binary)}`
}

function bounded(value: unknown, minimum: number, maximum: number): value is string {
  return typeof value === "string" && value.trim() === value && Array.from(value).length >= minimum && Array.from(value).length <= maximum
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function exactKeys(value: Record<string, unknown>, expected: readonly string[]): boolean {
  const keys = Object.keys(value)
  return keys.length === expected.length && expected.every((key) => Object.prototype.hasOwnProperty.call(value, key))
}

function compareVersions(left: string, right: string): number {
  const leftParts = left.split(".").map(Number)
  const rightParts = right.split(".").map(Number)
  for (let index = 0; index < 3; index += 1) {
    if (leftParts[index]! < rightParts[index]!) return -1
    if (leftParts[index]! > rightParts[index]!) return 1
  }
  return 0
}

function unique(values: string[]): void {
  if (new Set(values).size !== values.length) invalid()
}

function sameStrings(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

function invalid(): never {
  throw new Error("console.module_catalog_invalid")
}
