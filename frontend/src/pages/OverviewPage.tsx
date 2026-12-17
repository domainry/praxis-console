import { useOverviewFacts, type OverviewContext } from "./overviewFacts"

import { ArrowUpRight, BriefcaseBusiness, Gauge, ShieldCheck, Sparkles } from "lucide-react"

import { Button } from "@/components/ui/button"
import { SurfaceState } from "@/components/SurfaceState"
import { shellMessage } from "@/locales"
import type { SupportedLocale } from "@/modules/contracts"
import type { NavigationGroup } from "@/navigation"

import { groupIcons } from "@/modules/workAreas"

export function OverviewPage({
  session, routes, groups,
  onNavigate,
  locale,
  displayName,
  organization,
  catalogStatus,
  catalogReference,
  retryCatalog,
}: OverviewContext & {
  groups: NavigationGroup[]
  onNavigate: (key: string) => void
  locale: SupportedLocale
  displayName: string
  organization: string
  catalogStatus: "loading" | "ready" | "failed"
  catalogReference?: string
  retryCatalog: () => void
}) {
  const {facts,reload}=useOverviewFacts({session,routes},catalogStatus==="ready")
  const label=(key:string)=>{
    const value=facts[key]
    const labels=locale==="zh-CN"?["已完成","未完成","无查看权限","暂不可用","核对中"]:locale==="ja-JP"?["完了","未完了","権限なし","取得不可","確認中"]:["Complete","Incomplete","No access","Unavailable","Checking"]
    return labels[value===true?0:value===false?1:value==="denied"?2:value==="unavailable"?3:4]
  }
  const managementGroups = groups
    .map((group) => ({ ...group, items: group.items.filter((item) => item.key !== "overview") }))
    .filter((group) => group.items.length > 0)

  const authorizedKeys = new Set(managementGroups.flatMap((g) => g.items.map((item) => item.key)))
  const metric=(key:string,zh:string,en:string,ja:string)=>[locale==="zh-CN"?zh:locale==="ja-JP"?ja:en,typeof facts[key]==="number"?facts[key]:label(key)].join(" ")
  const actionShortcuts = [
    {
      key: "plugins",
      visible: authorizedKeys.has("plugins"),
      title: locale === "zh-CN" ? "插件审批" : locale === "ja-JP" ? "プラグイン承認待ち" : "Plugin Approvals & Governance",
      desc: metric("requests","待审接入","Pending","承認待ち")+" · "+metric("failures","分析失败","Failed analyses","分析失敗"),
    },
    {
      key: "models/routes",
      visible: authorizedKeys.has("models/routes") || authorizedKeys.has("models/connections"),
      target: authorizedKeys.has("models/routes") ? "models/routes" : "models/connections",
      title: locale === "zh-CN" ? "模型可用性" : locale === "ja-JP" ? "モデルルート・接続状態" : "Model Routes & Connections",
      desc: locale === "zh-CN" ? "测试模型连接，检查备用供应商是否可用" : locale === "ja-JP" ? "疎通確認・フェイルオーバー・失効接続を確認" : "Inspect upstream connectivity probes, failover chains, and revoked connections",
    },
    {
      key:"usage/policies",visible:authorizedKeys.has("usage/policies"),
      title:locale==="zh-CN"?"额度追加":locale==="ja-JP"?"追加枠":"Quota top-ups",
      desc:metric("quota","企业待审批","Pending","承認待ち"),
    },{
      key:"access-policies",visible:authorizedKeys.has("access-policies"),
      title:locale==="zh-CN"?"权限审查":locale==="ja-JP"?"権限レビュー":"Access reviews",
      desc:metric("access","进行中","Open","進行中"),
    },{
      key: "guard/reviews",
      visible: authorizedKeys.has("guard/reviews"),
      title: locale === "zh-CN" ? "安全事件复核" : locale === "ja-JP" ? "セキュリティ審査" : "Security Reviews",
      desc:metric("security","待复核","Pending","審査待ち"),
    },
    {
      key: "monitoring/alerts",
      visible: authorizedKeys.has("monitoring/alerts"),
      title: locale === "zh-CN" ? "运行告警" : locale === "ja-JP" ? "運用アラート" : "Operational Alerts",
      desc:metric("alerts","活跃及未处理（不含抑制）","Active + unprocessed","有効・未処理"),
    },
  ].filter((item) => item.visible)

  const steps = [
    ["models/connections", "接入第一个模型", "Connect a model", "モデルを接続", "添加密钥 → 选择模型 → 确认价格并发布", "Add a key, choose a model and confirm pricing.", "キー、モデル、料金を確認して公開します。"],
    ["members", "邀请同事", "Invite teammates", "メンバーを招待", "发送邀请 → 分配角色 → 核对访问范围", "Invite people, assign roles and review access.", "招待後にロールとアクセス範囲を確認します。"],
    ["usage/policies", "控制团队预算", "Set a team budget", "予算を設定", "选择团队和周期 → 设置额度与提醒", "Choose a scope and period, then set limits and alerts.", "対象と期間を選び、上限と通知を設定します。"],
    ["code/repositories", "连接代码仓库", "Connect a repository", "リポジトリを接続", "连接代码平台 → 勾选仓库与分支", "Connect a provider and select repositories.", "接続後にリポジトリを選択します。"],
    ["code/environments", "创建开发环境", "Start a workspace", "開発環境を作成", "选择模板 → 创建并启动 → 打开工作台", "Choose a template, launch and open the workbench.", "テンプレートを選び、起動して開きます。"],
    ["guard/policies", "保护敏感信息", "Protect sensitive data", "機密情報を保護", "选择安全模板 → 演练效果 → 发布策略", "Choose a template, test it and publish.", "テンプレートをテストして公開します。"],
  ] as const
  const onboardingSteps = steps.flatMap(([key, zh, en, ja, detail, detailEn, detailJa]) => {
    if (!authorizedKeys.has(key)) return []
    return [{ key, title: locale === "zh-CN" ? zh : locale === "ja-JP" ? ja : en,
      desc: locale === "zh-CN" ? detail : locale === "ja-JP" ? detailJa : detailEn,
      tracked: key !== "usage/policies" && key !== "code/environments" }]
  })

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
                <h3>{locale === "zh-CN" ? "快速接入向导" : locale === "ja-JP" ? "クイックセットアップ" : "Quick Setup Guide"}</h3><Button variant="ghost" size="sm" onClick={reload}>{locale==="zh-CN"?"刷新状态":"Refresh"}</Button>
              </header>
              <div>
                {onboardingSteps.map((step) => (
                  <Button unstyled type="button" className="management-link" key={step.key} onClick={() => onNavigate(step.key)}>
                    <ArrowUpRight aria-hidden="true" />
                    <span><strong>{step.title}</strong><small>{step.tracked && <b className="guide-progress" data-complete={facts[step.key] === true}>{label(step.key)} · </b>}{step.desc}</small></span>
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
