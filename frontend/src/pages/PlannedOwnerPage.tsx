import { SurfaceState } from "@/components/SurfaceState"
import { shellMessage } from "@/locales"
import type { SupportedLocale } from "@/modules/contracts"

export function AccessDeniedPage({ locale, onReturn }: { locale: SupportedLocale; onReturn: () => void }) {
  return (
    <div className="workspace-page">
      <SurfaceState
        tone="denied"
        title={shellMessage(locale, "access.title")}
        description={shellMessage(locale, "access.stateDescription")}
        action={onReturn}
        actionLabel={shellMessage(locale, "access.return")}
      />
    </div>
  )
}
