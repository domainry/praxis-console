import { ArrowRight, BriefcaseBusiness } from "lucide-react"

import { Button } from "@/components/ui/button"
import { SurfaceState } from "@/components/SurfaceState"
import { shellMessage } from "@/locales"
import type { SupportedLocale } from "@/modules/contracts"
import type { NavigationGroup } from "@/navigation"

export function OverviewPage({
  groups,
  onNavigate,
  locale,
  displayName,
  organization,
  catalogStatus,
  retryCatalog,
}: {
  groups: NavigationGroup[]
  onNavigate: (key: string) => void
  locale: SupportedLocale
  displayName: string
  organization: string
  catalogStatus: "loading" | "ready" | "failed"
  retryCatalog: () => void
}) {
  const managementGroups = groups
    .map((group) => ({ ...group, items: group.items.filter((item) => item.key !== "overview") }))
    .filter((group) => group.items.length > 0)

  return (
    <div className="workspace-page overview-page">
      <header className="page-heading overview-heading">
        <div>
          <p className="page-eyebrow">{shellMessage(locale, "overview.eyebrow")}</p>
          <h1>{shellMessage(locale, "overview.title", { name: displayName })}</h1>
          <p>{shellMessage(locale, "overview.description", { organization })}</p>
        </div>
      </header>

      <section className="overview-section" aria-labelledby="management-areas-title">
        <div className="section-heading">
          <div>
            <h2 id="management-areas-title">{shellMessage(locale, "overview.sectionTitle")}</h2>
            <p>{shellMessage(locale, "overview.sectionDescription")}</p>
          </div>
        </div>

        {catalogStatus === "loading" ? (
          <SurfaceState tone="loading" title={shellMessage(locale, "module.loading")} />
        ) : catalogStatus === "failed" ? (
          <SurfaceState tone="error" title={shellMessage(locale, "module.catalogFailed")} action={retryCatalog} actionLabel={shellMessage(locale, "module.retry")} />
        ) : managementGroups.length > 0 ? (
          <div className="management-directory">
            {managementGroups.map((group) => (
              <section className="management-group" key={group.key} aria-labelledby={`management-group-${group.key}`}>
                <header>
                  <h3 id={`management-group-${group.key}`}>{group.label}</h3>
                  <span>{group.items.length}</span>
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
                        <span aria-hidden="true"><Icon /></span>
                        <strong>{item.label}</strong>
                        <ArrowRight aria-hidden="true" />
                      </Button>
                    )
                  })}
                </div>
              </section>
            ))}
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
