import { useEffect, useState } from "react"
import { ArrowUpRight, BriefcaseBusiness, Building2, Code2, Gauge, Layers3, ShieldCheck, Sparkles } from "lucide-react"

import { Button } from "@/components/ui/button"
import { SurfaceState } from "@/components/SurfaceState"
import { shellMessage } from "@/locales"
import type { SupportedLocale } from "@/modules/contracts"
import type { NavigationGroup } from "@/navigation"

const groupIcons = { overview: Gauge, identity: Building2, resources: Layers3, development: Code2, security: ShieldCheck }

export function OverviewPage({
  groups,
  onNavigate,
  locale,
  displayName,
  organization,
  catalogStatus,
  catalogReference,
  retryCatalog,
}: {
  groups: NavigationGroup[]
  onNavigate: (key: string) => void
  locale: SupportedLocale
  displayName: string
  organization: string
  catalogStatus: "loading" | "ready" | "failed"
  catalogReference?: string
  retryCatalog: () => void
}) {
  const managementGroups = groups
    .map((group) => ({ ...group, items: group.items.filter((item) => item.key !== "overview") }))
    .filter((group) => group.items.length > 0)

  const authorizedKeys = new Set(managementGroups.flatMap((g) => g.items.map((item) => item.key)))
  const [liveCounts, setLiveCounts] = useState<{
    pendingPluginRequests?: number | "error"
    failedPluginPackages?: number | "error"
    pendingTopups?: number | "error"
  }>({})

  const hasPluginsAccess = authorizedKeys.has("plugins-management")
  const hasUsageAccess = authorizedKeys.has("organization-usage") || authorizedKeys.has("usage-policies")

  useEffect(() => {
    if (catalogStatus !== "ready" || typeof fetch !== "function") return
    const controller = new AbortController()
    const fetchCount = async (url: string, extractor: (data: Record<string, unknown>) => number): Promise<number | "error"> => {
      try {
        const res = await fetch(url, { credentials: "include", headers: { Accept: "application/json" }, signal: controller.signal })
        if (!res.ok) return "error"
        const data = (await res.json()) as Record<string, unknown>
        return extractor(data)
      } catch {
        return "error"
      }
    }

    if (hasPluginsAccess) {
      void fetchCount("/api/plugins-management/v1/requests?status=pending&page=1&page_size=1", (d) =>
        typeof d.total === "number" ? d.total : Array.isArray(d.items) ? d.items.length : 0,
      ).then((v) => {
        if (!controller.signal.aborted) setLiveCounts((prev) => ({ ...prev, pendingPluginRequests: v }))
      })
      void fetchCount("/api/plugins-management/v1/packages/versions", (d) => {
        const items = Array.isArray(d.items) ? d.items : []
        return items.filter((item) => (item as Record<string, unknown>).status === "analysis_failed").length
      }).then((v) => {
        if (!controller.signal.aborted) setLiveCounts((prev) => ({ ...prev, failedPluginPackages: v }))
      })
    }
    if (hasUsageAccess) {
      void fetchCount("/api/usage-management/v1/topup-requests?status=pending&page=1&page_size=1", (d) =>
        typeof d.total === "number" ? d.total : Array.isArray(d.items) ? d.items.length : 0,
      ).then((v) => {
        if (!controller.signal.aborted) setLiveCounts((prev) => ({ ...prev, pendingTopups: v }))
      })
    }
    return () => controller.abort()
  }, [catalogStatus, hasPluginsAccess, hasUsageAccess])

  const formatMetricSummary = (pending?: number | "error", failed?: number | "error", fallback = ""): string => {
    if (pending === undefined && failed === undefined) return fallback
    if (pending === "error" || failed === "error") {
      return locale === "zh-CN" ? "实时统计暂不可用，点击进入核查" : "Live metrics unavailable — click to inspect"
    }
    if (failed !== undefined) {
      return locale === "zh-CN"
        ? `待审接入 ${pending ?? 0} 项 · 安全分析失败 ${failed} 项`
        : `${pending ?? 0} pending requests · ${failed} failed analyses`
    }
    return locale === "zh-CN"
      ? `待审追加额度 ${pending ?? 0} 项`
      : `${pending ?? 0} pending quota top-ups`
  }

  const actionShortcuts = [
    {
      key: "plugins-management",
      visible: hasPluginsAccess,
      title: locale === "zh-CN" ? "插件待审批与治理" : locale === "ja-JP" ? "プラグイン承認待ち" : "Plugin Approvals & Governance",
      desc: formatMetricSummary(
        liveCounts.pendingPluginRequests,
        liveCounts.failedPluginPackages,
        locale === "zh-CN" ? "查看待审接入申请、安全分析失败项与已发布插件" : "Review pending requests, failed analyses, and published plugins",
      ),
    },
    {
      key: "model-routes",
      visible: authorizedKeys.has("model-routes") || authorizedKeys.has("model-connections"),
      target: authorizedKeys.has("model-routes") ? "model-routes" : "model-connections",
      title: locale === "zh-CN" ? "模型路由与连接健康" : locale === "ja-JP" ? "モデルルート・接続状態" : "Model Routes & Connections",
      desc: locale === "zh-CN" ? "核查上游连通性探测、容灾降级链与失效连接" : locale === "ja-JP" ? "疎通確認・フェイルオーバー・失効接続を確認" : "Inspect upstream connectivity probes, failover chains, and revoked connections",
    },
    {
      key: "organization-usage",
      visible: hasUsageAccess,
      target: authorizedKeys.has("organization-usage") ? "organization-usage" : "usage-policies",
      title: locale === "zh-CN" ? "用量趋势与额度风险" : locale === "ja-JP" ? "使用量とクォータリスク" : "Usage Trends & Quota Risk",
      desc: formatMetricSummary(
        liveCounts.pendingTopups,
        undefined,
        locale === "zh-CN" ? "查看企业/组织共享预算消耗、个人额度与追加申请" : "Monitor shared budgets, member quotas, and top-up approvals",
      ),
    },
    {
      key: "guard-findings",
      visible: authorizedKeys.has("guard-findings") || authorizedKeys.has("monitoring-incidents"),
      target: authorizedKeys.has("guard-findings") ? "guard-findings" : "monitoring-incidents",
      title: locale === "zh-CN" ? "安全复核与运行告警" : locale === "ja-JP" ? "セキュリティ確認とアラート" : "Security Reviews & Alerts",
      desc: locale === "zh-CN" ? "处理待复核安全事件与服务异常告警" : locale === "ja-JP" ? "未確認のセキュリティイベントとアラートを対応" : "Triage pending security findings and service incidents",
    },
  ].filter((item) => item.visible)

  const onboardingSteps = [
    { key: "model-connections", visible: authorizedKeys.has("model-connections") || authorizedKeys.has("model-routes"), target: authorizedKeys.has("model-connections") ? "model-connections" : "model-routes", title: locale === "zh-CN" ? "1. 接入模型供应商" : "1. Connect Model Provider", desc: locale === "zh-CN" ? "一步粘贴 API Key，自动托管密钥并配置路由" : "Paste API key to auto-provision secret and routes" },
    { key: "code-repositories", visible: authorizedKeys.has("code-repositories"), target: "code-repositories", title: locale === "zh-CN" ? "2. 一键连接代码仓库" : "2. Connect Git Repositories", desc: locale === "zh-CN" ? "粘贴 PAT 自动拉取仓库列表并批量绑定" : "Auto-discover GitHub/GitLab/Gitea repos and bind" },
    { key: "guard-policies", visible: authorizedKeys.has("guard-policies"), target: "guard-policies", title: locale === "zh-CN" ? "3. 配置安全护栏" : "3. Configure Safety Guardrails", desc: locale === "zh-CN" ? "启用密钥防泄露、PII 脱敏与风险拦截规则" : "Enable leak prevention and risk policies" },
    { key: "members", visible: authorizedKeys.has("members"), target: "members", title: locale === "zh-CN" ? "4. 批量导入企业成员" : "4. Invite & Import Members", desc: locale === "zh-CN" ? "支持 CSV 批量导入成员并配置 SSO 单点登录" : "Batch import via CSV or configure enterprise SSO" },
  ].filter((step) => step.visible)

  return (
    <div className="workspace-page overview-page">
      <header className="page-heading overview-heading">
        <div className="praxis-title">
          <h1>{shellMessage(locale, "overview.title", { name: displayName })}</h1>
          <praxis-tip label={shellMessage(locale, "overview.title", { name: displayName })} text={shellMessage(locale, "overview.description", { organization })} />
        </div>
      </header>

      {catalogStatus === "ready" && onboardingSteps.length > 0 && (
        <section className="overview-section" aria-label={locale === "zh-CN" ? "企业快速接入引导" : "Quick Setup Guide"}>
          <div className="management-directory">
            <section className="management-group" data-group="overview-onboarding">
              <header>
                <Sparkles aria-hidden="true" />
                <h3>{locale === "zh-CN" ? "快速接入向导" : locale === "ja-JP" ? "クイックセットアップ" : "Quick Setup Guide"}</h3>
              </header>
              <div>
                {onboardingSteps.map((step) => (
                  <Button unstyled type="button" className="management-link" key={step.key} onClick={() => onNavigate(step.target)}>
                    <ArrowUpRight aria-hidden="true" />
                    <span><strong>{step.title}</strong><small>{step.desc}</small></span>
                  </Button>
                ))}
              </div>
            </section>
          </div>
        </section>
      )}

      {catalogStatus === "ready" && actionShortcuts.length > 0 && (
        <section className="overview-section" aria-label={locale === "zh-CN" ? "待办与风险概览" : "Actionable Risks & Tasks"}>
          <div className="management-directory">
            <section className="management-group" data-group="overview-risks">
              <header>
                <ShieldCheck aria-hidden="true" />
                <h3>{locale === "zh-CN" ? "待办与风险入口" : locale === "ja-JP" ? "対応待ち・リスク概要" : "Actionable Tasks & Risks"}</h3>
              </header>
              <div>
                {actionShortcuts.map((card) => (
                  <Button
                    unstyled
                    type="button"
                    className="management-link"
                    key={card.key}
                    onClick={() => onNavigate(card.target ?? card.key)}
                  >
                    <Gauge aria-hidden="true" />
                    <span><strong>{card.title}</strong><small>{card.desc}</small></span>
                    <ArrowUpRight aria-hidden="true" />
                  </Button>
                ))}
              </div>
            </section>
          </div>
        </section>
      )}

      <section className="overview-section" aria-labelledby="management-areas-title">
        <h2 id="management-areas-title" className="sr-only">{shellMessage(locale, "overview.sectionTitle")}</h2>

        {catalogStatus === "loading" ? (
          <SurfaceState tone="loading" title={shellMessage(locale, "module.loading")} />
        ) : catalogStatus === "failed" ? (
          <SurfaceState tone="error" title={shellMessage(locale, "module.catalogFailed")} description={catalogReference} action={retryCatalog} actionLabel={shellMessage(locale, "module.retry")} />
        ) : managementGroups.length > 0 ? (
          <div className="management-directory">
            {managementGroups.map((group) => {
              const GroupIcon = groupIcons[group.key]
              return (
                <section className="management-group" data-group={group.key} key={group.key} aria-labelledby={`management-group-${group.key}`}>
                  <header>
                    <GroupIcon aria-hidden="true" />
                    <h3 id={`management-group-${group.key}`}>{group.label}</h3>
                  </header>
                  <div>
                    {group.items.map((item) => {
                      const Icon = item.icon
                      return (
                        <Button
                          unstyled
                          type="button"
                          className="management-link"
                          key={item.key}
                          aria-label={`${shellMessage(locale, "overview.open")} ${item.label}`}
                          onClick={() => onNavigate(item.key)}
                        >
                          <Icon aria-hidden="true" />
                          <span><strong>{item.label}</strong>{item.hint && <small>{item.hint}</small>}</span>
                          <ArrowUpRight aria-hidden="true" />
                        </Button>
                      )
                    })}
                  </div>
                </section>
              )
            })}
          </div>
        ) : (
          <SurfaceState
            tone="empty"
            icon={<BriefcaseBusiness />}
            title={shellMessage(locale, "overview.emptyTitle")}
            description={shellMessage(locale, "overview.emptyDescription")}
          />
        )}
      </section>
    </div>
  )
}
