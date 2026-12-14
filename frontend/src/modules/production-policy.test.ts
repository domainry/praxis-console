import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"

const expectedPolicy = "default-src 'self'; base-uri 'none'; object-src 'none'; frame-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; media-src 'none'; form-action 'self'"

describe("Console production browser policy", () => {
  it("allows only same-origin code, API calls, and service workers", async () => {
    const html = await readFile(resolve(process.cwd(), "index.html"), "utf8")
    expect(html).toContain(`http-equiv="Content-Security-Policy" content="${expectedPolicy}"`)
    expect(html).not.toMatch(/unsafe-eval|script-src[^;]*(?:blob:|data:)|connect-src[^;]*https?:/i)
  })

  it("keeps every business capability behind the signed Source Owner catalog", async () => {
    const packageJSON = JSON.parse(await readFile(resolve(process.cwd(), "package.json"), "utf8")) as {
      dependencies?: Record<string, string>
    }
    const packageLock = await readFile(resolve(process.cwd(), "package-lock.json"), "utf8")
    const shellSources = await Promise.all([
      "src/EnterpriseShell.tsx",
      "src/navigation.tsx",
      "src/App.tsx",
    ].map((path) => readFile(resolve(process.cwd(), path), "utf8")))

    expect(packageJSON.dependencies).not.toHaveProperty("@domainry/knowledge-ui")
    expect(packageLock).not.toContain("node_modules/@domainry/knowledge-ui")
    expect(shellSources.join("\n")).not.toMatch(/projectClient|IntegrationOAuth|OwnerCollectionPage|ConsoleResourcePage|AuditPage|AutomationsPage|DeliveryPage|IntegrationsPage|LifecyclePage/)
  })
})
