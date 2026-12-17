import type { SupportedLocale } from "./contracts"

export const organizationKeys = "secrets/tenant"
export const signingKeys = "identity/workload-keys"
export const keyPages = [organizationKeys, signingKeys]

export const keyLabels: Record<SupportedLocale, { title: string; tabs: string[] }> = {
  "zh-CN": { title: "密钥管理", tabs: ["组织密钥", "服务签名密钥"] },
  "en-US": { title: "Key management", tabs: ["Organization secrets", "Service signing keys"] },
  "ja-JP": { title: "鍵管理", tabs: ["組織のシークレット", "サービス署名鍵"] },
}
