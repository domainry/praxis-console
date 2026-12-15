import type { ConsoleSourceModule, SourceModuleRegistration } from "./contracts"

const registryProperty = "__PRAXIS_CONSOLE_SOURCE_MODULE_REGISTRY_V1__"
const moduleRegistrationTimeoutMilliseconds = 15_000
const registrations = new Map<string, Promise<SourceModuleRegistration>>()
const pending = new Map<string, { resolve(value: SourceModuleRegistration): void; reject(error: Error): void }>()

type RegistryWindow = Window & {
  __PRAXIS_CONSOLE_SOURCE_MODULE_REGISTRY_V1__?: { register(value: SourceModuleRegistration): void }
}

installRegistry()

export function loadSourceModule(module: ConsoleSourceModule, onAssetLoad?: (outcome: "succeeded" | "failed") => void): Promise<SourceModuleRegistration> {
  const key = registrationKey(module.module_key, module.version)
  const existing = registrations.get(key)
  if (existing) return existing
  const loading = loadPinnedScript(module, key).catch((error) => {
    registrations.delete(key)
    throw error
  })
  if (onAssetLoad) void loading.then(() => onAssetLoad("succeeded"), () => onAssetLoad("failed"))
  registrations.set(key, loading)
  return loading
}

export function forgetSourceModule(module: ConsoleSourceModule): void {
  registrations.delete(registrationKey(module.module_key, module.version))
}

function loadPinnedScript(module: ConsoleSourceModule, key: string): Promise<SourceModuleRegistration> {
  if (pending.has(key)) return Promise.reject(new Error("console.module_registration_conflict"))
  const registration = new Promise<SourceModuleRegistration>((resolve, reject) => {
    pending.set(key, {
      resolve,
      reject,
    })
  })
  const script = document.createElement("script")
  script.type = "module"
  script.src = module.frontend_entry
  script.integrity = module.integrity
  script.crossOrigin = "anonymous"
  script.referrerPolicy = "no-referrer"
  script.dataset.praxisSourceModule = key
  const timeout = window.setTimeout(() => {
    pending.get(key)?.reject(new Error("console.module_registration_timeout"))
  }, moduleRegistrationTimeoutMilliseconds)
  const loaded = new Promise<void>((resolve, reject) => {
    script.addEventListener("load", () => resolve(), { once: true })
    script.addEventListener("error", () => {
      const error = new Error("console.module_integrity_or_network_failed")
      pending.get(key)?.reject(error)
      reject(error)
    }, { once: true })
  })
  document.head.append(script)
  return Promise.all([registration, loaded]).then(([value]) => {
    pending.delete(key)
    validateRegistration(module, value)
    return value
  }).catch((cause) => {
    pending.delete(key)
    script.remove()
    throw cause instanceof Error ? cause : new Error("console.module_load_failed")
  }).finally(() => {
    window.clearTimeout(timeout)
  })
}

function installRegistry(): void {
  const target = window as RegistryWindow
  if (Object.prototype.hasOwnProperty.call(target, registryProperty)) throw new Error("console.module_registry_conflict")
  const registry = Object.freeze({
    register(value: SourceModuleRegistration) {
      if (!value || typeof value.moduleKey !== "string" || typeof value.version !== "string") throw new Error("console.module_registration_invalid")
      const receiver = pending.get(registrationKey(value.moduleKey, value.version))
      if (!receiver) throw new Error("console.module_registration_unexpected")
      receiver.resolve(value)
    },
  })
  Object.defineProperty(target, registryProperty, { value: registry, enumerable: false, configurable: false, writable: false })
}

function validateRegistration(module: ConsoleSourceModule, value: SourceModuleRegistration): void {
  if (value.moduleKey !== module.module_key || value.ownerService !== module.owner_service || value.version !== module.version ||
      !value.exports || module.routes.some((route) => typeof value.exports[route.export] !== "function")) {
    throw new Error("console.module_registration_invalid")
  }
}

function registrationKey(moduleKey: string, version: string): string {
  return `${moduleKey}@${version}`
}

declare global {
  interface Window {
    __PRAXIS_CONSOLE_SOURCE_MODULE_REGISTRY_V1__?: { register(value: SourceModuleRegistration): void }
  }
}
