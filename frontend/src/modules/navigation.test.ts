import { describe, expect, it } from "vitest"
import { Cpu, Users } from "lucide-react"

import type { NavigationGroup } from "../navigation"
import type { ConsoleSourceModule } from "./contracts"
import { authorizedModuleRoutes } from "./useSourceModules"
import { matchesTask } from "./tasks"
import { mergeSourceNavigation } from "./navigation"

const base: NavigationGroup[] = [{
  key: "identity",
  label: "组织与权限",
  items: [{ key: "members", label: "用户管理", icon: Users, sourceOwner: "praxis-identity" }],
}]

const usageBase: NavigationGroup[] = [{
  key: "resources",
  label: "资源与消费",
  items: [{ key: "models", label: "模型管理", icon: Cpu, sourceOwner: "praxis-llm-gateway" }],
}]

const developmentBase: NavigationGroup[] = [{ key: "development", label: "研发环境", items: [] }]

const module = {
  owner_service: "praxis-identity",
  navigation: [{
    group: "identity", key: "workload-keys", route: "/identity/workload-keys", icon: "key-round",
    labels: { "en-US": "Workload keys", "zh-CN": "工作负载密钥", "ja-JP": "ワークロードキー" },
    required_capabilities: ["praxis_service_workload_key.read"],
  }],
} as ConsoleSourceModule

const usageModule = {
  owner_service: "praxis-llm-usage",
  navigation: [{
    group: "resources", key: "my-usage", route: "/usage/me", icon: "receipt-text",
    labels: { "en-US": "My usage", "zh-CN": "我的用量", "ja-JP": "自分の使用量" },
    required_capabilities: ["usage.own.read"],
  }],
} as ConsoleSourceModule

const controlModule = {
  owner_service: "praxis-control",
  navigation: [{
    group: "development", key: "control-resources", route: "/code/resources", icon: "server",
    labels: { "en-US": "Resources", "zh-CN": "资源", "ja-JP": "リソース" },
    required_capabilities: ["code.control_resources.read"],
  }],
} as ConsoleSourceModule

describe("Source Owner navigation", () => {
  it("hides an unauthorized module route", () => {
    const result = mergeSourceNavigation(base, [module], "zh-CN", new Set())
    expect(result[0]?.items.map((item) => item.key)).toEqual(["members"])
  })

  it("adds an authorized localized route to the owning shell group", () => {
    const result = mergeSourceNavigation(base, [module], "ja-JP", new Set(["praxis_service_workload_key.read"]))
    expect(result[0]?.items[1]).toMatchObject({
      key: "identity/workload-keys",
      label: "ワークロードキー",
      sourceOwner: "praxis-identity",
    })
  })

  it("adds Usage only from its signed module and exact capability", () => {
    expect(mergeSourceNavigation(usageBase, [usageModule], "zh-CN", new Set())[0]?.items.map((item) => item.key)).toEqual(["models"])
    expect(mergeSourceNavigation(usageBase, [usageModule], "zh-CN", new Set(["usage.own.read"]))[0]?.items[1]).toMatchObject({
      key: "usage/me",
      label: "我的用量",
      sourceOwner: "praxis-llm-usage",
    })
  })

  it("adds Control resources only to the development group", () => {
    expect(mergeSourceNavigation(developmentBase, [controlModule], "zh-CN", new Set())[0]).toBeUndefined()
    expect(mergeSourceNavigation(developmentBase, [controlModule], "zh-CN", new Set(["code.control_resources.read"]))[0]?.items[0]).toMatchObject({
      key: "code/resources",
      label: "资源",
      sourceOwner: "praxis-control",
    })
  })

  it("creates the signed Source Owner group when the Console base has only Overview", () => {
    const selfService = {
      ...module,
      navigation: [{
        group: "security", key: "account-security", route: "/identity/account-security", icon: "shield-check",
        labels: { "en-US": "Account security", "zh-CN": "账号安全", "ja-JP": "アカウントセキュリティ" },
        required_capabilities: [],
      }],
    } as ConsoleSourceModule
    const result = mergeSourceNavigation([{ key: "overview", label: "企业概览", items: [] }], [selfService], "zh-CN", new Set())
    expect(result).toEqual([expect.objectContaining({ label: "安全与治理", items: [expect.objectContaining({ key: "identity/account-security", label: "账号安全" })] })])
  })
})

it("finds authorized tasks by goal, translated name or a combination of terms", () => {
  const [group] = mergeSourceNavigation([], [usageModule], "zh-CN", new Set(["usage.own.read"]))
  const item = group.items[0]
  expect(matchesTask(item, group.label, "扣费", "zh-CN")).toBe(true)
  expect(matchesTask(item, group.label, "查余额", "zh-CN")).toBe(true)
  expect(matchesTask(item, group.label, "我的账单", "zh-CN")).toBe(true)
  expect(matchesTask(item, group.label, "MY usage", "zh-CN")).toBe(true)
  expect(matchesTask(item, group.label, "个人  扣费", "zh-CN")).toBe(true)
  expect(matchesTask(item, group.label, "扣费 邀请", "zh-CN")).toBe(false)
})

it("hides personal secrets from navigation and direct routes while keeping organization secrets", () => {
  const navigation = ["mine", "tenant"].map((key) => ({
    ...module.navigation[0]!, key, route: `/secrets/${key}`,
    required_capabilities: [key === "mine" ? "secret.own.manage" : "secret.tenant.manage"],
  }))
  const secrets = {
    ...module, owner_service: "praxis-secret", navigation,
    routes: navigation.map(({ route, required_capabilities }) => ({ path: route, export: "Secrets", required_capabilities })),
  }
  const permissions = new Set(["secret.own.manage", "secret.tenant.manage"])
  const groups = mergeSourceNavigation([], [secrets], "zh-CN", permissions)
  expect(groups.flatMap(group => group.items.map(item => item.key))).toEqual(["secrets/tenant"])
  expect([...authorizedModuleRoutes([secrets], permissions).keys()]).toEqual(["/secrets/tenant"])
})
