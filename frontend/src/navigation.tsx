import type { LucideIcon } from "lucide-react"
import { Building2, CircleDollarSign, Code2, LayoutDashboard, Rocket, UserCog } from "lucide-react"

import { shellMessage } from "@/locales"
import type { SupportedLocale } from "@/modules/contracts"

export type NavigationGroupKey = "overview" | "identity" | "resources" | "development" | "security"

export type NavigationItem = {
  key: string
  label: string
  icon: LucideIcon
  hint?: string
  aliases?: string[]
  permission?: string
  sourceOwner: string
  status?: "ready" | "planned"
}

export type NavigationGroup = {
  key: NavigationGroupKey
  label: string
  items: NavigationItem[]
}

export function navigationGroups(locale: SupportedLocale): NavigationGroup[] {
  return [{
    key: "overview",
    label: shellMessage(locale, "group.overview"),
    items: [
      { key: "overview", label: shellMessage(locale, "group.overview"), icon: LayoutDashboard, sourceOwner: "praxis-console" },
    ],
  }]
}

export function accessibleNavigation(_defaultRole: string, permissions: string[] = [], locale: SupportedLocale = "zh-CN") {
  const keys = permissions.map((permission) => permission.split(";", 1)[0])
  return navigationGroups(locale)
    .map((group) => ({
      ...group,
      items: group.items.filter((item) =>
        item.key === "overview" || !item.permission || keys.some((key) => key.startsWith(item.permission!)),
      ),
    }))
    .filter((group) => group.items.length > 0)
}

export function navigationItem(key: string, locale: SupportedLocale = "zh-CN") {
  return navigationGroups(locale).flatMap((group) => group.items).find((item) => item.key === key)
}

export const productIcon = Building2
export const engineerIcon = Code2
export const deploymentIcon = Rocket
export const billingIcon = CircleDollarSign
export const userIcon = UserCog
