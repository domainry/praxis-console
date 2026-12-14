import { SurfaceState } from "@/components/SurfaceState"
import { shellMessage } from "@/locales"
import type { SupportedLocale } from "@/modules/contracts"

export function AccessDeniedPage({ locale }: { locale: SupportedLocale }) {
  return (
    <div className="workspace-page">
      <header className="page-heading"><div><p className="page-eyebrow">{shellMessage(locale, "access.eyebrow")}</p><h1>{shellMessage(locale, "access.title")}</h1><p>{shellMessage(locale, "access.description")}</p></div></header>
      <SurfaceState tone="denied" title={shellMessage(locale, "access.stateTitle")} description={shellMessage(locale, "access.stateDescription")} />
    </div>
  )
}
