import type { IdentitySession } from "../auth-client"
import type { ChoiceSource, SupportedLocale } from "./contracts"
import { loadSourceModule } from "./loader"
import { sourceModuleRequest } from "./transport"
import type { AuthorizedModuleRoute } from "./useSourceModules"

const providers = {
  organizations: "/organizations", roles: "/roles", members: "/members",
  playgroundWorkspaces: "/code/resources",workspaces: "/code/resources", models: "/models/catalog", routes: "/models/routes",
  connections: "/models/connections", modelSecrets: "/secrets/tenant", modelGrants: "/secrets/tenant",
  gitSecrets: "/secrets/tenant", gitGrants: "/secrets/tenant",
}

const consumers: Record<string, (keyof typeof providers)[]> = {
  "/plugins": ["members", "organizations", "roles"],
  "/usage/tenant": ["members","organizations"],
  "/guard/policies": ["organizations", "roles"], "/guard/detectors": ["organizations", "roles"],
  "/identity/resource-delegations": ["workspaces"],
  "/code/resources": ["members"], "/code/infrastructure": ["members"], "/code/sessions": ["members"],
  "/code/repositories": ["gitSecrets", "gitGrants"], "/code/environments": ["models"],
  "/usage/policies": ["members", "roles", "organizations"],
  "/models/routes": ["playgroundWorkspaces","members","organizations","roles"],
  "/models/connections": ["modelSecrets", "modelGrants","members","organizations","roles"],
  "/secrets/mine": ["routes", "connections"], "/secrets/tenant": ["routes", "connections"],
}

// Consumers can request named projections only. The owning module keeps its own API parser and signed bindings.
export function choiceDirectory(session: IdentitySession, locale: SupportedLocale, path: string,
  routes: Map<string, AuthorizedModuleRoute>, capabilities: Set<string>, lifetime: AbortSignal) {
  const directory: Record<string, ChoiceSource> = {}
  for (const kind of consumers[path] ?? []) {
    const provider = routes.get(providers[kind])
    if (!provider) continue
    const { module } = provider
    directory[kind] = async (cancel, parent) => {
      const signal = AbortSignal.any([lifetime, cancel])
      signal.throwIfAborted()
      const registration = await loadSourceModule(module)
      signal.throwIfAborted()
      if (!registration.provideChoices) throw new Error("console.options_unavailable")
      const result = await registration.provideChoices({
        locale, userId: session.user.id,
        hasCapability: name => capabilities.has(name),
        request(input) {
          if ((input.init?.method ?? "GET") !== "GET") throw new Error("console.options_read_only")
          return sourceModuleRequest(session, module, input, signal)
        },
      }, kind, signal, parent)
      signal.throwIfAborted()
      if (kind === "members" || kind === "organizations" || kind === "roles") {
        return result.map(item => ({
          ...item, detail: item.detail?.split(" · ").filter(part => part !== item.value).join(" · ") || undefined,
        }))
      }
      return result
    }
  }
  return Object.freeze(directory)
}
