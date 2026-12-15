const API_ORIGIN = (import.meta.env.VITE_PRAXIS_API_ORIGIN ?? "").replace(/\/$/, "")
const nativeFetch = globalThis.fetch.bind(globalThis)
const nativeJSONStringify = JSON.stringify

export const consoleObservationKinds = [
  "identity_dependency",
  "login_shell",
  "module_catalog",
  "module_asset_load",
  "page_availability",
] as const

export type ConsoleObservationKind = typeof consoleObservationKinds[number]
export type ConsoleObservationOutcome = "succeeded" | "failed"
export type ConsoleObservationSession = { access_token: string }

const storagePrefix = "praxis.console.observation."
const lastSent = new Map<string, number>()

// A reload renews the shell and its modules in a burst. Keep only timestamps
// in this tab so the server's per-principal budget still has room for failures.
function recentlySent(key: string, now: number, interval: number): boolean {
  let previous = lastSent.get(key) ?? 0
  try {
    previous = Number(window.sessionStorage.getItem(storagePrefix + key)) || previous
  } catch {
    // Storage can be disabled by browser policy.
  }
  return previous > 0 && previous <= now && now - previous < interval
}

function markSent(key: string, now: number) {
  lastSent.set(key, now)
  try {
    window.sessionStorage.setItem(storagePrefix + key, String(now))
  } catch {
    // In-memory throttling still applies until the next reload.
  }
}

export async function reportConsoleObservation(
  session: ConsoleObservationSession,
  kind: ConsoleObservationKind,
  outcome: ConsoleObservationOutcome,
): Promise<void> {
  if (!session.access_token || !consoleObservationKinds.includes(kind)) return
  const now = Date.now()
  if (recentlySent("limited", now, 60_000)) return
  if (outcome === "succeeded") {
    if (recentlySent(kind, now, 5_000)) return
    markSent(kind, now)
  }
  try {
    const response = await nativeFetch(`${API_ORIGIN}/api/console/observations`, {
      method: "POST",
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      referrerPolicy: "no-referrer",
      keepalive: true,
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${session.access_token}`,
        "Content-Type": "application/json",
      },
      body: nativeJSONStringify({
        contract_version: "praxis-console-observation-event-v1",
        kind,
        outcome,
      }),
    })
    if (response.status === 429) markSent("limited", Date.now())
  } catch {
    // Monitoring is intentionally best-effort and must never block Console use.
  }
}
