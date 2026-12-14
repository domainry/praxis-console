import enUS from "./en-US"
import jaJP from "./ja-JP"
import zhCN from "./zh-CN"
import type { ShellMessageKey } from "./types"
import type { SupportedLocale } from "@/modules/contracts"

const catalogs = {
  "en-US": enUS,
  "zh-CN": zhCN,
  "ja-JP": jaJP,
} satisfies Record<SupportedLocale, Record<ShellMessageKey, string>>

export const languageOptions: Array<{ locale: SupportedLocale; label: string }> = [
  { locale: "en-US", label: "English" },
  { locale: "zh-CN", label: "中文" },
  { locale: "ja-JP", label: "日本語" },
]

export function shellMessage(locale: SupportedLocale, key: ShellMessageKey, values: Record<string, string | number> = {}): string {
  return catalogs[locale][key].replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name: string) => String(values[name] ?? match))
}

export type { ShellMessageKey } from "./types"
