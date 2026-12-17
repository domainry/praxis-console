import type { LucideIcon } from "lucide-react"
import { Building2, CircleDollarSign, Code2, Rocket, UserCog } from "lucide-react"



export type SourceGroupKey = "overview" | "identity" | "resources" | "development" | "security"

export type NavigationGroupKey = SourceGroupKey | "engineering" | "models" | "credentials" | "monitoring" | "diagnostics" | "account" | "other"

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

export const productIcon = Building2
export const engineerIcon = Code2
export const deploymentIcon = Rocket
export const billingIcon = CircleDollarSign
export const userIcon = UserCog
