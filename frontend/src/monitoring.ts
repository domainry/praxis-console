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

export async function reportConsoleObservation(
  session: ConsoleObservationSession,
  kind: ConsoleObservationKind,
  outcome: ConsoleObservationOutcome,
): Promise<void> {
  if (!session.access_token || !consoleObservationKinds.includes(kind)) return
  try {
    await nativeFetch(`${API_ORIGIN}/api/console/observations`, {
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
  } catch {
    // Monitoring is intentionally best-effort and must never block Console use.
  }
}
