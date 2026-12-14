import { afterEach, describe, expect, it, vi } from "vitest"

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe("Console browser monitoring boundary", () => {
  it("sends only the closed event contract with the current human bearer", async () => {
    const request = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    vi.stubGlobal("fetch", request)
    const { reportConsoleObservation } = await import("./monitoring")

    await reportConsoleObservation({ access_token: "browser-token-private" }, "module_asset_load", "failed")

    expect(request).toHaveBeenCalledTimes(1)
    const [url, init] = request.mock.calls[0] as [string, RequestInit]
    expect(url).toBe("/api/console/observations")
    expect(init.credentials).toBe("omit")
    expect(init.redirect).toBe("error")
    expect(init.headers).toEqual({
      Accept: "application/json",
      Authorization: "Bearer browser-token-private",
      "Content-Type": "application/json",
    })
    expect(JSON.parse(String(init.body))).toEqual({
      contract_version: "praxis-console-observation-event-v1",
      kind: "module_asset_load",
      outcome: "failed",
    })
    expect(String(init.body)).not.toContain("tenant")
    expect(String(init.body)).not.toContain("url")
    expect(String(init.body)).not.toContain("error")
  })

  it("never blocks the product when observation delivery fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network contains private details")))
    const { reportConsoleObservation } = await import("./monitoring")
    await expect(reportConsoleObservation({ access_token: "browser-token-private" }, "page_availability", "succeeded")).resolves.toBeUndefined()
  })
})
