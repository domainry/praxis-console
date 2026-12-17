import {
  BellRing, Bot, Boxes, Building2, Cable, CalendarClock, ChartNoAxesColumn, ChartNoAxesCombined, ChartPie, ClipboardCheck, FileKey2, Fingerprint, Gauge, GitBranch, Handshake, HeartPulse, KeyRound, Laptop, ListOrdered, LogIn, MessagesSquare, Network, RadioTower, ReceiptText, Route, ScanSearch, Server, ServerCog, ShieldAlert, ShieldCheck, SlidersHorizontal, SquareTerminal, Stethoscope, Target, UserCog, Users, Vault, Waypoints, Wrench, type LucideIcon,
} from "lucide-react"

import type { NavigationItem } from "@/navigation"
import { shellMessage, type ShellMessageKey } from "@/locales"
import { taskKeywords } from "@/locales/zh-CN"
import type { SupportedLocale } from "./contracts"

// Only decorate a route after the signed catalog and capability checks select it.
const tasks: Record<string, [LucideIcon, ShellMessageKey]> = {
  "plugins": [Boxes, "task.plugins"],
  "monitoring/overview": [Gauge, "task.monitoring/overview"],
  "monitoring/services": [Server, "task.monitoring/services"],
  "monitoring/capacity": [ChartNoAxesColumn, "task.monitoring/capacity"],
  "monitoring/queues": [ListOrdered, "task.monitoring/queues"],
  "monitoring/dependencies": [Network, "task.monitoring/dependencies"],
  "monitoring/slo": [Target, "task.monitoring/slo"],
  "monitoring/alerts": [BellRing, "task.monitoring/alerts"],
  "monitoring/diagnosis": [Stethoscope, "task.monitoring/diagnosis"],
  "monitoring/traces": [Route, "task.monitoring/traces"],
  "monitoring/controls": [CalendarClock, "task.monitoring/controls"],
  "monitoring/pipeline": [RadioTower, "task.monitoring/pipeline"],
  "identity/workload-keys": [FileKey2, "task.identity/workload-keys"],
  "organizations": [Building2, "task.organizations"],
  "members": [Users, "task.members"],
  "roles": [UserCog, "task.roles"],
  "service-accounts": [Bot, "task.service-accounts"],
  "sso": [LogIn, "task.sso"],
  "secrets/mine": [KeyRound, "task.secrets/mine"],
  "secrets/tenant": [Vault, "task.secrets/tenant"],
  "usage/me": [ChartNoAxesCombined, "task.usage/me"],
  "usage/tenant": [ChartPie, "task.usage/tenant"],
  "usage/policies": [SlidersHorizontal, "task.usage/policies"],
  "models/catalog": [Boxes, "task.models/catalog"],
  "models/connections": [Cable, "task.models/connections"],
  "models/pricing": [ReceiptText, "task.models/pricing"],
  "models/routes": [Waypoints, "task.models/routes"],
  "code/resources": [ServerCog, "task.code/resources"],
  "code/repositories": [GitBranch, "task.code/repositories"],
  "code/environments": [SquareTerminal, "task.code/environments"],
  "code/infrastructure": [HeartPulse, "task.code/infrastructure"],
  "code/sessions": [MessagesSquare, "task.code/sessions"],
  "access-policies": [ClipboardCheck, "task.access-policies"],
  "identity/trusted-devices": [Laptop, "task.identity/trusted-devices"],
  "identity/resource-delegations": [Handshake, "task.identity/resource-delegations"],
  "identity/account-security": [Fingerprint, "task.identity/account-security"],
  "code/tool-policy": [Wrench, "task.code/tool-policy"],
  "guard/reviews": [ShieldAlert, "task.guard/reviews"],
  "guard/policies": [ShieldCheck, "task.guard/policies"],
  "guard/detectors": [ScanSearch, "task.guard/detectors"],
}

export function taskPresentation(route: string, locale: SupportedLocale, fallback: LucideIcon) {
  const task = Object.hasOwn(tasks, route) ? tasks[route] : undefined
  return task ? { icon: task[0], hint: shellMessage(locale, task[1]) } : { icon: fallback }
}

export function matchesTask(item: NavigationItem, group: string, query: string, locale: SupportedLocale) {
  const terms = query.trim().toLocaleLowerCase(locale).split(/\s+/)
  const keywords = locale === "zh-CN" && Object.hasOwn(taskKeywords, item.key) ? taskKeywords[item.key] : ""
  const text = [item.label, item.hint, group, keywords, ...(item.aliases ?? [])].join(" ").toLocaleLowerCase(locale)
  return terms.every(term => text.includes(term))
}
