import { supportedLocales, type SupportedLocale } from "./contracts"

const preferenceKey = "praxis.console.locale"

export function resolveShellLocale(): SupportedLocale {
  const saved = safeSavedLocale()
  if (saved) return saved
  for (const language of navigator.languages ?? [navigator.language]) {
    const resolved = resolveLocale(language)
    if (resolved) return resolved
  }
  return "en-US"
}

export function resolveLocale(value: string): SupportedLocale | undefined {
  const normalized = value.trim().toLowerCase()
  if (normalized === "zh-cn" || normalized.startsWith("zh-hans") || normalized === "zh") return "zh-CN"
  if (normalized === "ja-jp" || normalized === "ja" || normalized.startsWith("ja-")) return "ja-JP"
  if (normalized === "en-us" || normalized === "en" || normalized.startsWith("en-")) return "en-US"
  return supportedLocales.find((locale) => locale.toLowerCase() === normalized)
}

export function saveShellLocale(locale: SupportedLocale): void {
  document.documentElement.lang = locale
  try {
    window.localStorage.setItem(preferenceKey, locale)
  } catch {
    // Browser storage is optional; the active document still uses the selected locale.
  }
}

function safeSavedLocale(): SupportedLocale | undefined {
  try {
    const value = window.localStorage.getItem(preferenceKey)
    return value ? resolveLocale(value) : undefined
  } catch {
    return undefined
  }
}
