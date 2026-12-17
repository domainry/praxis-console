import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { mergeSourceNavigation } from "@/modules/navigation"
import type { ConsoleSourceModule } from "@/modules/contracts"
import { afterEach, expect, it, vi } from "vitest"
import { OverviewPage } from "./OverviewPage"

afterEach(cleanup)

const links = [
  ["guard-reviews", "/guard/reviews", "guard_security_finding.read", "安全事件复核", "security"],
  ["monitoring-alerts", "/monitoring/alerts", "monitoring.overview.read", "运行告警", "overview"],
  ["control-repositories", "/code/repositories", "code.repositories.read", "连接代码仓库", "development"],
] as const

const modules = links.map(([key, route, capability, , group]) => ({
  owner_service: key.split("-")[0],
  navigation: [{ key, route, group, labels: { "zh-CN": key }, icon: "shield-check", required_capabilities: [capability] }],
} as ConsoleSourceModule))

it.each([0, 1, 2, 3, 4])("opens only authorized module paths for permission mask %i", async (mask) => {
  const capabilities = new Set(links.filter((_, i) => mask & (1 << i)).map(link => link[2]))
  const groups = mergeSourceNavigation([], modules, "zh-CN", capabilities)
  const navigate = vi.fn()
  const user = userEvent.setup()
  render(<OverviewPage groups={groups} onNavigate={navigate}
    locale="zh-CN" displayName="Admin" organization="Example" catalogStatus="ready" retryCatalog={vi.fn()} />)
  for (const [, route, capability, label] of links) {
    const button = screen.queryByRole("button", { name: new RegExp(label) })
    if (!capabilities.has(capability)) {
      expect(button).toBeNull()
      continue
    }
    expect(button).toBeTruthy()
    await user.click(button!)
    expect(navigate).toHaveBeenLastCalledWith(route.slice(1))
  }
  expect(navigate).toHaveBeenCalledTimes(capabilities.size)
})
