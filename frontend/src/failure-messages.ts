import { IdentityError } from "./auth-client"
import { shellMessage } from "./locales"
import type { SupportedLocale } from "./modules/contracts"

export function identityFailureDetails(locale: SupportedLocale, error: IdentityError): string {
  const code = /^[a-z0-9_.-]{1,100}$/i.test(error.code) ? error.code : ""
  const requestID = /^[a-z0-9_.:-]{1,128}$/i.test(error.requestID) ? error.requestID : ""
  return [`HTTP ${error.status}`, code,
    requestID && `${shellMessage(locale, "password.requestId")} ${requestID}`].filter(Boolean).join(" · ")
}

export function passwordFailureMessage(locale: SupportedLocale, error: unknown): string {
  if (!(error instanceof IdentityError)) return shellMessage(locale, "password.errorUnconfirmed")
  const key = error.status >= 500 ? "password.errorUnconfirmed"
    : error.status === 429 ? "password.errorThrottled"
    : error.status === 401 || error.status === 403 ? "password.errorDenied"
    : "password.errorUpdate"
  return `${shellMessage(locale, key)} ${identityFailureDetails(locale, error)}`
}
