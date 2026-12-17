import { isConsolePageVisible } from "./pageVisibility"
import { Activity, Bot, Boxes, Cpu, Fingerprint, KeyRound, Laptop, LockKeyhole, Network, ReceiptText, Search, Server, ShieldCheck, Users, Workflow, type LucideIcon } from "lucide-react"

import { taskPresentation } from "./tasks"
import { shellMessage } from "@/locales"
import type { NavigationGroup, SourceGroupKey, NavigationItem } from "../navigation"
import type { ConsoleSourceModule, SupportedLocale } from "./contracts"

const groupOrder: NavigationGroup["key"][] = ["identity", "development", "resources", "security", "overview"]

const icons: Record<string, LucideIcon> = {
  boxes: Boxes,
  search: Search,
  "key-round": KeyRound,
  cpu: Cpu,
  "receipt-text": ReceiptText,
  "shield-check": ShieldCheck,
  activity: Activity,
  server: Server,
  network: Network,
  users: Users,
  bot: Bot,
  "lock-keyhole": LockKeyhole,
  fingerprint: Fingerprint,
  "laptop-key": Laptop,
  workflow: Workflow,
}

export function mergeSourceNavigation(
  base: NavigationGroup[],
  modules: ConsoleSourceModule[],
  locale: SupportedLocale,
  capabilities: Set<string>,
): NavigationGroup[] {
  const groups = base.map((group) => ({ ...group, items: [...group.items] }))
  for (const module of modules) {
    for (const item of module.navigation) {
      if (!isConsolePageVisible(item.route)) continue
      if (!item.required_capabilities.every((capability) => capabilities.has(capability))) continue
      const groupKey = item.group as SourceGroupKey
      const label = shellMessage(locale, `group.${groupKey}`)
      let group = groups.find((candidate) => candidate.key === groupKey)
      const Icon = icons[item.icon]
      if (!label || !Icon) continue
      if (!group) {
        group = { key: groupKey, label, items: [] }
        groups.push(group)
      }
      if (groupKey === "overview" && item.route.startsWith("/monitoring/")) group.label = shellMessage(locale, "group.monitoring")
      const routeKey = item.route.slice(1)
      const navigation: NavigationItem = { key: routeKey, label: item.labels[locale], aliases: Object.values(item.labels), ...taskPresentation(routeKey, locale, Icon), sourceOwner: module.owner_service }
      if (!group.items.some((candidate) => candidate.key === routeKey)) group.items.push(navigation)
    }
  }
  // Put team administration before the more specialized signing-key workflow.
  const identity = groups.find(group => group.key === "identity")
  if (identity) {
    identity.items.sort((a, b) => Number(a.key === "identity/workload-keys") - Number(b.key === "identity/workload-keys"))
  }
  return groups
    .filter((group) => group.items.length > 0)
    .sort((left, right) => groupOrder.indexOf(left.key) - groupOrder.indexOf(right.key))
}
