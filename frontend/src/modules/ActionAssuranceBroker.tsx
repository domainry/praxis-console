import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { ShieldCheck, X } from "lucide-react"

import { authClient, type ActionAssuranceRequest, type IdentityProviderChallenge, type IdentitySession } from "../auth-client"
import { AccessibleDialog } from "../components/AccessibleDialog"
import { Button } from "../components/ui/button"
import { Input } from "../components/ui/input"
import { shellMessage } from "../locales"
import type { SupportedLocale } from "./contracts"

type Pending = { challenge: IdentityProviderChallenge; resolve(token: string): void; reject(cause: Error): void }

export function useActionAssuranceBroker(session: IdentitySession, locale: SupportedLocale, transport: ActionAssuranceRequest): { request(): Promise<string>; dialog: ReactNode } {
  const [pending, setPending] = useState<Pending | null>(null)
  const [code, setCode] = useState("")
  const [error, setError] = useState("")
  const [verifying, setVerifying] = useState(false)
  const pendingRef = useRef<Pending | null>(null)
  const busy = useRef(false)
  const mounted = useRef(true)

  const finish = useCallback((cause?: Error, token?: string) => {
    const current = pendingRef.current
    if (!current) return
    pendingRef.current = null
    busy.current = false
    setPending(null); setCode(""); setError(""); setVerifying(false)
    if (token) current.resolve(token)
    else current.reject(cause ?? new Error("console.action_assurance_cancelled"))
  }, [])

  const request = useCallback(async (): Promise<string> => {
    if (busy.current) throw new Error("console.action_assurance_busy")
    busy.current = true
    try {
      const challenge = await authClient.beginActionAssurance(transport)
      if (!mounted.current) throw new Error("console.action_assurance_cancelled")
      return await new Promise<string>((resolve, reject) => {
        const value = { challenge, resolve, reject }
        pendingRef.current = value
        setPending(value); setCode(""); setError(""); setVerifying(false)
      })
    } catch (cause) {
      busy.current = false
      throw cause
    }
  }, [transport])

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      const current = pendingRef.current
      pendingRef.current = null
      busy.current = false
      current?.reject(new Error("console.action_assurance_cancelled"))
    }
  }, [])

  async function verify() {
    const current = pendingRef.current
    if (!current || verifying) return
    if (!/^\d{6}$/.test(code)) { setError(shellMessage(locale, "assurance.invalid")); return }
    setVerifying(true); setError("")
    try {
      const receipt = await authClient.verifyActionAssurance(transport, session, current.challenge, code)
      if (pendingRef.current !== current) return
      finish(undefined, receipt.token)
    } catch {
      if (pendingRef.current !== current) return
      setError(shellMessage(locale, "assurance.failed")); setCode(""); setVerifying(false)
    }
  }

  const dialog = pending ? <AccessibleDialog ariaLabel={shellMessage(locale, "assurance.title")} className="confirmation-dialog" onClose={() => finish()}>
    <header><div><p className="page-eyebrow">{shellMessage(locale, "assurance.eyebrow")}</p><h2>{shellMessage(locale, "assurance.title")}</h2></div><Button variant="ghost" size="icon" aria-label={shellMessage(locale, "assurance.cancel")} onClick={() => finish()}><X /></Button></header>
    <div className="confirmation-copy"><span aria-hidden="true"><ShieldCheck /></span><p>{shellMessage(locale, "assurance.description")}</p></div>
    <label className="confirmation-input"><span>{shellMessage(locale, "assurance.codeLabel")}</span><Input autoFocus inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" value={code} aria-invalid={Boolean(error)} aria-describedby={error ? "action-assurance-error" : pending.challenge.masked_destination ? "action-assurance-destination" : undefined} onChange={(event) => { setCode(event.target.value.replace(/\D/g, "").slice(0, 6)); setError(""); }} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void verify(); } }} />
      {pending.challenge.masked_destination ? <small id="action-assurance-destination">{shellMessage(locale, "assurance.destination", { destination: pending.challenge.masked_destination })}</small> : null}
      {error ? <small id="action-assurance-error" role="alert">{error}</small> : null}
    </label>
    <footer><Button variant="outline" disabled={verifying} onClick={() => finish()}>{shellMessage(locale, "assurance.cancel")}</Button><Button disabled={verifying || code.length !== 6} onClick={() => void verify()}>{shellMessage(locale, verifying ? "assurance.verifying" : "assurance.confirm")}</Button></footer>
  </AccessibleDialog> : null

  return { request, dialog }
}
