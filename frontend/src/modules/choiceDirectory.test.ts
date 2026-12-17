import { beforeEach, describe, expect, it, vi } from "vitest"
import type { IdentitySession } from "../auth-client"
import type { ChoiceReader, SourceModuleRegistration } from "./contracts"
import { choiceDirectory } from "./choiceDirectory"
import { loadSourceModule } from "./loader"
import { sourceModuleRequest } from "./transport"
import type { AuthorizedModuleRoute } from "./useSourceModules"

vi.mock("./loader", () => ({ loadSourceModule: vi.fn() }))
vi.mock("./transport", () => ({ sourceModuleRequest: vi.fn() }))

const session = { user: { id: "current-user" } } as IdentitySession
const provider = { module: { module_key: "praxis-secret" } } as AuthorizedModuleRoute
const authorized = new Map([["/secrets/tenant", provider]])
const directory = (signal: AbortSignal, path = "/models/connections", routes = authorized) =>
  choiceDirectory(session, "zh-CN", path, routes, new Set(), signal)

function register(provideChoices: SourceModuleRegistration["provideChoices"]) {
  vi.mocked(loadSourceModule).mockResolvedValue({ provideChoices } as SourceModuleRegistration)
}

describe("resource choices across signed modules", () => {
  beforeEach(() => { vi.resetAllMocks() })

  it("keeps budget directory identifiers out of labels and honors source permissions", async () => {
    const { signal } = new AbortController()
    const picks = directory(signal, "/usage/policies", new Map([["/members", provider], ["/roles", provider]]))
    expect(picks.organizations).toBeUndefined()
    register(async () => [{ value: "member-1", label: "Lin", detail: "lin@example.com · member-1" }])
    expect(await picks.members(signal)).toEqual([{ value: "member-1", label: "Lin", detail: "lin@example.com" }])
    expect(picks.roles).toBeTypeOf("function")
  })

  it("requires both a declared consumer and an authorized provider route", () => {
    const { signal } = new AbortController()
    expect(Object.keys(directory(signal, "/models/routes"))).toEqual([])
    expect(Object.keys(directory(signal, "/models/connections", new Map()))).toEqual([])
    expect(Object.keys(directory(signal))).toEqual(["modelSecrets", "modelGrants"])
    expect(loadSourceModule).not.toHaveBeenCalled()
  })

  it("uses the provider’s binding and the selected parent for read operations", async () => {
    const request = { audience: "secret", path: "/grants", init: { method: "GET" } }
    register(async (reader, kind, signal, parent) => {
      expect([reader.userId, kind, parent]).toEqual(["current-user", "modelGrants", "secret-1"])
      expect(signal.aborted).toBe(false)
      await reader.request(request)
      return [{ label: "Current", value: "grant-1" }]
    })
    const { signal } = new AbortController()
    expect(await directory(signal).modelGrants!(signal, "secret-1")).toEqual([{ label: "Current", value: "grant-1" }])
    expect(sourceModuleRequest).toHaveBeenCalledWith(session, provider.module, request, expect.any(AbortSignal))
  })

  it("blocks writes before transport", async () => {
    register(async (reader: ChoiceReader) => {
      await reader.request({ audience: "secret", path: "/grants", init: { method: "POST" } })
      return []
    })
    const { signal } = new AbortController()
    await expect(directory(signal).modelSecrets!(signal)).rejects.toThrow("options_read_only")
    expect(sourceModuleRequest).not.toHaveBeenCalled()
  })

  it("discards late responses on navigation or cancellation", async () => {
    for (const index of [0, 1]) {
      const stops = [new AbortController(), new AbortController()]
      register(async () => {
        stops[index]!.abort()
        return [{ value: "old", label: "Old" }]
      })
      await expect(directory(stops[0]!.signal).modelSecrets!(stops[1]!.signal)).rejects.toMatchObject({ name: "AbortError" })
    }
  })
})
