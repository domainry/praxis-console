import { keyPages, keyLabels } from "./keyManagement"
import { BookOpen, Activity, Blocks, Building2, Code2, KeyRound, Layers3, LayoutDashboard, Settings2, ShieldCheck, Stethoscope, UserRound } from "lucide-react"
import type { NavigationItem, NavigationGroup, NavigationGroupKey } from "../navigation"
import type { SupportedLocale } from "./contracts"

// Presentation only. The signed catalog and capability filter decide what exists.
export const groupIcons = {
  overview: LayoutDashboard, development: Code2, engineering: Layers3, identity: Building2, models: Blocks,
  security: ShieldCheck, credentials: KeyRound, monitoring: Activity,
  diagnostics: Stethoscope, resources: Settings2, account: UserRound, other: Layers3,
}

const sections = {
  workspace: ["工作空间", "Workspace", "ワークスペース"],
  company: ["企业管理", "Company administration", "企業管理"],
  operations: ["平台运维", "Platform operations", "運用管理"],
}

const areas: [NavigationGroupKey, keyof typeof sections | null, string, string, string, string[]][] = [
  ["development", null, "我的工作", "My work", "マイワーク", [
    "code/environments", "work/repositories", "work/requests", "usage/me",
  ]],
  ["identity", null, "企业管理", "Organization & access", "組織と権限", [
    "members", "organizations", "roles", "access-policies", "company/approvals", "company/workflows", "sso",
  ]],
  ["engineering", null, "研发管理", "Engineering", "開発管理", [
    "code/repositories", "code/resources", "engineering/templates",
    "service-accounts", ...keyPages,
  ]],
  ["models", null, "模型管理", "Model management", "モデル管理", [
    "models/connections", "models/routes", "models/pricing", "usage/tenant", "usage/policies",
  ]],
  ["security", null, "AI 安全", "AI security", "AI セキュリティ", [
    "guard/policies", "guard/detectors", "guard/reviews", "code/tool-policy", "plugins",
  ]],
  ["monitoring", "operations", "运行监控", "Monitoring", "稼働監視", [
    "monitoring/overview", "monitoring/services", "monitoring/capacity", "monitoring/queues",
    "monitoring/dependencies", "monitoring/slo",
  ]],
  ["diagnostics", "operations", "故障排查", "Troubleshooting", "障害調査", [
    "monitoring/alerts", "monitoring/diagnosis", "monitoring/traces", "code/infrastructure", "code/sessions",
  ]],
  ["resources", "operations", "运维管理", "Maintenance", "メンテナンス管理", [
    "operations/hosts", "operations/pool", "monitoring/controls", "monitoring/pipeline",
  ]],
  ["account", null, "个人中心", "My account", "個人設定", [
    "identity/account-security", "identity/trusted-devices",
  ]],
]

const names: Record<string, string> = {
  "usage/me": "我的用量", "service-accounts": "自动化账号",
  "code/repositories": "代码仓库管理", "code/resources": "开发机管理", "code/environments": "我的开发机", "code/infrastructure": "工作区连接状态",
  "code/sessions": "会话查询", "identity/resource-delegations": "工作区委托授权",
  "models/connections": "模型供应商",
  "guard/reviews": "风险事件", "code/tool-policy": "工具权限", "monitoring/diagnosis": "故障诊断",
  "monitoring/slo": "服务达标率", "monitoring/traces": "请求追踪与日志", "monitoring/controls": "维护窗口",
  "monitoring/pipeline": "监控数据采集", "monitoring/services": "服务状态", "monitoring/queues": "任务积压",
  "monitoring/dependencies": "服务依赖", "monitoring/capacity": "资源余量",
}

type WorkArea = NavigationGroup & { section?: string }

export const modelSections = [
  { pages: ["guard/policies","guard/detectors"], titles: {"zh-CN":"安全策略","en-US":"Security policies","ja-JP":"セキュリティポリシー"}, aliases:["敏感内容检测","风险处置策略","源码外发","密钥防泄露","提示词攻击"] },
  { pages: ["models/routes","models/pricing"], titles: {"zh-CN":"模型中心","en-US":"Model center","ja-JP":"モデルセンター"}, aliases:["模型列表","计价方案","试跑"] },
  { pages: ["usage/tenant","usage/policies"], titles: {"zh-CN":"用量与预算","en-US":"Usage & budgets","ja-JP":"利用量と予算"}, aliases:["用量概览","调用记录","额度流水","本月账户余额","预算策略","追加审批"] },
]

export function workAreas(groups: NavigationGroup[], locale: SupportedLocale, canManageTemplates = false): WorkArea[] {
  const remaining = new Map(groups.flatMap(g => g.items.map(item => [item.key, item] as const)))
  const result: WorkArea[] = []
  for (const key of ["overview","plugins/mine","models/catalog","identity/resource-delegations","secrets/mine"]) remaining.delete(key)
  const keys = keyPages.flatMap(key => remaining.has(key) ? [remaining.get(key)!] : [])
  if (keys.length) {
    const [first, ...others] = keys
    for (const item of others) remaining.delete(item.key)
    remaining.set(first.key, {
      ...first, label: keyLabels[locale].title, icon: KeyRound, hint: undefined,
      aliases: keys.flatMap(item => [item.label, keyLabels[locale].tabs[keyPages.indexOf(item.key)], ...(item.aliases ?? [])]),
    })
  }
  for (const section of modelSections) {
    const [first,...others] = section.pages.flatMap(key => remaining.has(key) ? [remaining.get(key)!] : [])
    if (!first) continue
    for (const other of others) remaining.delete(other.key)
    remaining.set(first.key, {...first,label: section.titles[locale],hint:undefined,
      aliases:[...section.aliases,...[first,...others].flatMap(i=>[i.label,...(i.aliases??[])])]})
  }
  const templates = remaining.get("code/environments")
  if (templates && canManageTemplates && remaining.has("code/resources")) {
    const resources = remaining.get("code/resources")!
    remaining.set(resources.key, { ...resources, aliases: [...(resources.aliases ?? []), "镜像模板", "Image templates", "イメージテンプレート"] })
  } else if (templates && canManageTemplates) {
    remaining.set("engineering/templates", { ...templates, key: "engineering/templates", label: locale === "zh-CN" ? "开发机管理" : locale === "ja-JP" ? "開発マシン管理" : "Machine management", icon: BookOpen, hint: undefined, aliases: ["镜像模板", "Image templates", "イメージテンプレート"] })
  }
  const repositories = remaining.get("code/repositories")
  if (repositories) {
    remaining.set(repositories.key, { ...repositories, aliases: [...(repositories.aliases ?? []), "Git 平台连接", "仓库绑定", "GitHub 治理"] })
  }
  const language = locale === "zh-CN" ? 0 : locale === "ja-JP" ? 2 : 1
  for (const [key, section, zh, en, ja, routes] of areas) {
    const items = routes.flatMap(route => {
      const item = remaining.get(route)
      if (!item) return []
      remaining.delete(route)
      const label = locale === "zh-CN" ? names[route] : undefined
      return label ? [{ ...item, label, aliases: [...(item.aliases ?? []), item.label] }] : [item]
    })
    if (items.length) result.push({ key, section: section ? sections[section][language] : undefined, label: [zh, en, ja][language], items })
  }
  // Keep new catalog routes discoverable until they have an explicit placement.
  if (remaining.size) result.push({key: "other", label: locale === "zh-CN" ? "其他功能" : locale === "ja-JP" ? "その他" : "Other", items: [...remaining.values()]})
  return result
}

export function sourcePage(key:string) {
  return key==="engineering/templates"?"code/environments":key
}

export function landingPage(items:NavigationItem[], role:string, roles:string[], last:string) {
  const allowed=new Set(items.map(i=>i.key))
  if(allowed.has(last))return last
  const keys=[role,...roles]
  const preferences:[RegExp,string][]=[
    [/security|auditor/,"guard/reviews"],
    [/operator|operations|sre|ops_admin/,"monitoring/overview"],
    [/administrator|admin$/,"members"],
    [/developer|engineer/,"code/environments"],
  ]
  for(const [pattern,key] of preferences){
    if(keys.some(r=>pattern.test(r)) && allowed.has(key))return key
  }
  return items[0]?.key??""
}
