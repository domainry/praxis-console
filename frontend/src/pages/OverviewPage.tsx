import { ArrowUpRight, BriefcaseBusiness, Building2, Code2, Gauge, Layers3, ShieldCheck } from "lucide-react"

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

  return (
    <div className="workspace-page overview-page">
      <header className="page-heading overview-heading">
        <div>
          <h1>{shellMessage(locale, "overview.title", { name: displayName })}</h1>
          <p>{shellMessage(locale, "overview.description", { organization })}</p>
        </div>
      </header>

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
