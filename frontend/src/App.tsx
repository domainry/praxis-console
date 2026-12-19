import { FormEvent, useEffect, useRef, useState } from "react"
import { Building2, ChevronDown } from "lucide-react"

import "@/components/ui/help-tip"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select } from "@/components/ui/select"
import { languageOptions, shellMessage } from "@/locales"
import type { SupportedLocale } from "@/modules/contracts"
import { resolveShellLocale, saveShellLocale } from "@/modules/locale"

import {
  authClient,
  IdentityChallengeRequired,
  IdentityError,
  IdentityTenantSelectionRequired,
  type IdentityProvider,
  type IdentityProviderChallenge,
  type IdentitySession,
  type IdentityTenantMembership,
} from "./auth-client"
import { identityFailureDetails, passwordFailureMessage } from "./failure-messages"
import { ApplicationLogin, MicroserviceSSOAuthorize, applicationRequest, ssoAuthorizeRequest } from "./ApplicationLogin"
import { EnterpriseShell } from "./EnterpriseShell"
import { reportConsoleObservation } from "./monitoring"

type IdentityProviderLoginState = { provider: string; state: string; returnURL: string }

const IDENTITY_PROVIDER_LOGIN_KEY = "praxis.identity.provider_login"

class ProductMessageError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ProductMessageError"
  }
}

function productMessage(cause: unknown, fallback: string): string {
  return cause instanceof ProductMessageError ? cause.message : fallback
}

function identityReturnURL() {
  return `${window.location.origin}/auth/callback`
}

async function completeIdentityCallback(locale: SupportedLocale): Promise<IdentitySession> {
  const query = new URLSearchParams(window.location.search)
  window.history.replaceState(null, "", "/")
  const serialized = window.sessionStorage.getItem(IDENTITY_PROVIDER_LOGIN_KEY)
  window.sessionStorage.removeItem(IDENTITY_PROVIDER_LOGIN_KEY)
  const states = query.getAll("state")
  if (states.length !== 1 || !validCallbackValue(states[0])) {
    throw new ProductMessageError(shellMessage(locale, "auth.errorCallbackStateMissing"))
  }
  if (!serialized) throw new ProductMessageError(shellMessage(locale, "auth.errorStateExpired"))
  let pending: IdentityProviderLoginState | null
  try {
    pending = JSON.parse(serialized) as IdentityProviderLoginState | null
  } catch {
    throw new ProductMessageError(shellMessage(locale, "auth.errorStateInvalid"))
  }
  if (!pending?.provider || pending.state !== states[0] || pending.returnURL !== identityReturnURL()) {
    throw new ProductMessageError(shellMessage(locale, "auth.errorStateMismatch"))
  }
  const errors = query.getAll("error")
  if (errors.length) throw new ProductMessageError(shellMessage(locale, "auth.errorProviderRejected"))
  const codes = query.getAll("code")
  if (codes.length !== 1 || !validCallbackValue(codes[0])) {
    throw new ProductMessageError(shellMessage(locale, "auth.errorCallbackCodeMissing"))
  }
  return authClient.exchangeAuthorizationCode(codes[0], pending.returnURL)
}

function validCallbackValue(value: string): boolean {
  return value.length > 0 && value.length <= 2_048 && !/[\s\u0000-\u001f\u007f]/.test(value)
}

type AuthState =
  | { kind: "loading" }
  | { kind: "signing-out" }
  | { kind: "anonymous"; message?: string }
  | { kind: "tenant-selection"; memberships: IdentityTenantMembership[]; expiresAt: string }
  | { kind: "authenticated"; session: IdentitySession }

function LanguageSelector({ locale, onChange }: { locale: SupportedLocale; onChange: (locale: SupportedLocale) => void }) {
  const options = languageOptions.map((option) => ({
    value: option.locale,
    label: option.label,
    lang: option.locale,
  }))
  return (
    <div className="auth-language-switcher">
      <label className="sr-only" htmlFor="interface-language">{shellMessage(locale, "language.label")}</label>
      <Select
        unstyled
        id="interface-language"
        aria-label={shellMessage(locale, "language.label")}
        value={locale}
        options={options}
        onChange={(event) => onChange(event.target.value as SupportedLocale)}
      />
    </div>
  )
}

type LocalizedNotice =
  | { kind: "key"; key: Parameters<typeof shellMessage>[1]; params?: Record<string, string>; error?: IdentityError }
  | { kind: "text"; text: string }

function renderNotice(locale: SupportedLocale, notice: LocalizedNotice | null): string {
  if (!notice) return ""
  if (notice.kind === "text") return notice.text
  const message = shellMessage(locale, notice.key, notice.params)
  return notice.error ? `${message} ${identityFailureDetails(locale, notice.error)}` : message
}

function LoginPage({
  initialMessage,
  locale,
  onLocaleChange,
  onAuthenticated,
  onTenantSelection,
}: {
  initialMessage?: string
  locale: SupportedLocale
  onLocaleChange: (locale: SupportedLocale) => void
  onAuthenticated: (session: IdentitySession) => void
  onTenantSelection: (selection: IdentityTenantSelectionRequired) => void
}) {
  const [login, setLogin] = useState("")
  const [password, setPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [providerSubmitting, setProviderSubmitting] = useState("")
  const [enterprise, setEnterprise] = useState(false)
  const [domain, setDomain] = useState("")
  const [discovery, setDiscovery] = useState<{ domain: string; providers: IdentityProvider[] } | null>(null)
  const [challenge, setChallenge] = useState<IdentityProviderChallenge | null>(null)
  const [verificationCode, setVerificationCode] = useState("")
  const [notice, setNotice] = useState<LocalizedNotice | null>(initialMessage ? { kind: "text", text: initialMessage } : null)
  const error = renderNotice(locale, notice)

  function switchLoginMethod() {
    setEnterprise(!enterprise)
    setShowPassword(false)
    setPassword("")
    setDiscovery(null)
    setNotice(null)
  }

  async function discoverEnterpriseProviders(event: FormEvent) {
    event.preventDefault()
    const requestedDomain = domain.trim()
    if (!requestedDomain.includes(".") || /[\s/@:\\]/.test(requestedDomain)) {
      setNotice({ kind: "key", key: "auth.enterpriseDomainInvalid" })
      return
    }
    setSubmitting(true)
    setDiscovery(null)
    setNotice(null)
    try {
      const providers = await authClient.discoverEnterpriseProviders(requestedDomain)
      setDiscovery({ domain: requestedDomain, providers })
    } catch (cause) {
      const key = cause instanceof IdentityError && cause.status === 400 ? "auth.enterpriseDomainInvalid" : "auth.enterpriseLookupFailed"
      setNotice({ kind: "key", key })
    } finally {
      setSubmitting(false)
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!login.trim() || !password) {
      setNotice({ kind: "key", key: "auth.errorCredentials" })
      return
    }
    setSubmitting(true)
    setNotice(null)
    try {
      onAuthenticated(await authClient.login(login.trim(), password))
    } catch (cause) {
      if (cause instanceof IdentityChallengeRequired) {
        setChallenge(cause.challenge)
        setVerificationCode("")
      } else if (cause instanceof IdentityTenantSelectionRequired) {
        onTenantSelection(cause)
      } else {
        const error = cause instanceof IdentityError ? cause : undefined
        const key = error?.status === 429 ? "auth.errorThrottled"
          : error?.status === 401 || error?.status === 403 ? "auth.errorRejected" : "auth.errorLogin"
        setNotice({ kind: "key", key, error })
      }
    } finally {
      setSubmitting(false)
    }
  }

  async function verify(event: FormEvent) {
    event.preventDefault()
    if (!challenge || !verificationCode.trim()) {
      setNotice({ kind: "key", key: "auth.errorCode" })
      return
    }
    setSubmitting(true)
    setNotice(null)
    try {
      onAuthenticated(await authClient.verifyProvider(challenge.provider, challenge.state, verificationCode.trim()))
    } catch (cause) {
      if (cause instanceof IdentityChallengeRequired) setChallenge(cause.challenge)
      else if (cause instanceof IdentityTenantSelectionRequired) onTenantSelection(cause)
      else setNotice({ kind: "key", key: "auth.errorVerify" })
    } finally {
      setSubmitting(false)
    }
  }

  async function startProvider(provider: IdentityProvider) {
    if (!discovery) return
    setProviderSubmitting(provider.key)
    setNotice(null)
    try {
      const returnURL = identityReturnURL()
      const providerChallenge = await authClient.startProvider(provider.key, returnURL, discovery.domain)
      if (!providerChallenge.auth_url) throw new ProductMessageError(shellMessage(locale, "auth.errorProviderURLMissing", { provider: provider.label || provider.key }))
      const authorizationURL = new URL(providerChallenge.auth_url)
      if (authorizationURL.protocol !== "https:" || authorizationURL.username || authorizationURL.password) {
        throw new ProductMessageError(shellMessage(locale, "auth.errorProviderURLUnsafe", { provider: provider.label || provider.key }))
      }
      window.sessionStorage.setItem(IDENTITY_PROVIDER_LOGIN_KEY, JSON.stringify({
        provider: provider.key,
        state: providerChallenge.state,
        returnURL,
      } satisfies IdentityProviderLoginState))
      window.location.assign(authorizationURL.href)
    } catch (cause) {
      if (cause instanceof ProductMessageError) {
        setNotice({ kind: "text", text: cause.message })
      } else {
        setNotice({ kind: "key", key: "auth.errorProviderStart" })
      }
      setProviderSubmitting("")
    }
  }

  return (
    <main className="login-page">
      <LanguageSelector locale={locale} onChange={onLocaleChange} />
      <aside className="login-story" aria-label={shellMessage(locale, "auth.storyAria")}>
        <div className="login-brand"><span className="product-mark" aria-hidden="true">P</span>Praxis</div>
        <div className="login-story-copy">
          <h1>{shellMessage(locale, "auth.storyTitle")}</h1>
          <p>{shellMessage(locale, "auth.storyDescription")}</p>
        </div>
      </aside>
      <section className="login-panel" aria-labelledby="login-title">
        <form className="login-card" onSubmit={challenge ? verify : enterprise ? discoverEnterpriseProviders : submit}>
          <div>
            <h2 id="login-title">{shellMessage(locale, challenge ? "auth.challengeTitle" : enterprise ? "auth.enterpriseTitle" : "auth.loginTitle")}</h2>
            <p className="muted">{challenge ? shellMessage(locale, "auth.challengeDescription", { provider: challenge.provider }) : shellMessage(locale, enterprise ? "auth.enterpriseDescription" : "auth.loginDescription")}</p>
          </div>
          {error && <p className="error-banner" role="alert">{error}</p>}
          {challenge ? <label>
            <span>{shellMessage(locale, "auth.codeLabel")}</span>
            <Input autoFocus inputMode="numeric" autoComplete="one-time-code" value={verificationCode} onChange={(event) => setVerificationCode(event.target.value.trim())} />
            {challenge.masked_destination && <small className="muted">{shellMessage(locale, "auth.codeSent", { destination: challenge.masked_destination })}</small>}
          </label> : enterprise ? <div className="grid gap-2">
            <span className="praxis-title">
              <label htmlFor="enterprise-domain">{shellMessage(locale, "auth.enterpriseDomain")}</label>
              <praxis-tip label={shellMessage(locale, "auth.enterpriseDomain")} text={shellMessage(locale, "auth.enterpriseDomainHelp")} description-id="enterprise-domain-help" />
            </span>
            <Input id="enterprise-domain" autoFocus autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={253}
              aria-describedby="enterprise-domain-help" value={domain} disabled={submitting || Boolean(providerSubmitting)}
              onChange={(event) => { setDomain(event.target.value); setDiscovery(null); setNotice(null) }} />
          </div> : <>
            <label>
              <span>{shellMessage(locale, "auth.loginLabel")}</span>
              <Input autoCapitalize="none" spellCheck={false} autoComplete="username" value={login} onChange={(event) => setLogin(event.target.value)} />
            </label>
            <label>
              <span>{shellMessage(locale, "auth.passwordLabel")}</span>
              <span className="password-field">
                <Input
                  autoComplete="current-password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
                <Button type="button" variant="ghost" size="sm" onClick={() => setShowPassword((visible) => !visible)}>
                  {shellMessage(locale, showPassword ? "auth.hide" : "auth.show")}
                </Button>
              </span>
            </label>
          </>}
          <Button type="submit" disabled={submitting || Boolean(providerSubmitting)}>
            {shellMessage(locale, submitting ? "auth.submitting" : challenge ? "auth.verify" : enterprise ? "auth.enterpriseFind" : "auth.login")}
          </Button>
          {challenge && <Button type="button" variant="outline" onClick={() => { setChallenge(null); setVerificationCode(""); setNotice(null) }}>{shellMessage(locale, "auth.back")}</Button>}
          {!challenge && enterprise && discovery && (discovery.providers.length === 0
            ? <p className="muted" role="status">{shellMessage(locale, "auth.enterpriseNoProviders")}</p>
            : <div className="provider-login">
            <div><span>{shellMessage(locale, "auth.providerDivider")}</span></div>
            {discovery.providers.map((provider) => <Button key={provider.key} type="button" variant="outline" disabled={submitting || Boolean(providerSubmitting)} onClick={() => void startProvider(provider)}>
              {providerSubmitting === provider.key ? shellMessage(locale, "auth.redirecting") : provider.label || provider.key}
            </Button>)}
          </div>)}
          {!challenge && <Button type="button" variant="outline" disabled={submitting || Boolean(providerSubmitting)} onClick={switchLoginMethod}>
            {shellMessage(locale, enterprise ? "auth.enterpriseUsePassword" : "auth.enterpriseTitle")}
          </Button>}
        </form>
      </section>
    </main>
  )
}

function TenantSelectionPage({
  memberships,
  expiresAt,
  locale,
  onLocaleChange,
  onAuthenticated,
}: {
  memberships: IdentityTenantMembership[]
  expiresAt: string
  locale: SupportedLocale
  onLocaleChange: (locale: SupportedLocale) => void
  onAuthenticated: (session: IdentitySession) => void
}) {
  const [submitting, setSubmitting] = useState("")
  const [error, setError] = useState("")

  async function selectTenant(membership: IdentityTenantMembership) {
    setSubmitting(membership.tenant_id)
    setError("")
    try {
      onAuthenticated(await authClient.selectTenant(membership.tenant_id))
    } catch {
      setError(shellMessage(locale, "tenant.selectFailed"))
      setSubmitting("")
    }
  }

  return (
    <main className="login-page">
      <LanguageSelector locale={locale} onChange={onLocaleChange} />
      <aside className="login-story" aria-label={shellMessage(locale, "tenant.storyAria")}>
        <div className="login-brand"><span className="product-mark" aria-hidden="true">P</span>Praxis</div>
        <div className="login-story-copy">
          <h1>{shellMessage(locale, "tenant.storyTitle")}</h1>
          <p>{shellMessage(locale, "tenant.storyDescription")}</p>
        </div>
      </aside>
      <section className="login-panel" aria-labelledby="tenant-selection-title">
        <div className="login-card tenant-selection-card">
          <div>
            <p className="eyebrow">{shellMessage(locale, "tenant.selectEyebrow")}</p>
            <h2 id="tenant-selection-title">{shellMessage(locale, "tenant.selectTitle")}</h2>
            <p className="muted">{shellMessage(locale, "tenant.selectDescription")}</p>
          </div>
          {error && <p className="error-banner" role="alert">{error}</p>}
          <div className="tenant-membership-list">
            {memberships.map((membership) => (
              <Button
                unstyled
                key={membership.tenant_id}
                type="button"
                disabled={Boolean(submitting)}
                onClick={() => void selectTenant(membership)}
              >
                <span><Building2 /></span>
                <div><strong>{membership.label}</strong><small>{tenantRoleSummary(membership, locale)}</small></div>
                <ChevronDown />
              </Button>
            ))}
          </div>
          <p className="muted tenant-selection-expiry">{shellMessage(locale, "tenant.expires", { time: new Date(expiresAt).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" }) })}</p>
        </div>
      </section>
    </main>
  )
}

function PasswordInput({
  id,
  label,
  help,
  locale,
  autoComplete,
  value,
  onChange,
}: {
  id: string
  label: string
  help?: string
  locale: SupportedLocale
  autoComplete: "current-password" | "new-password"
  value: string
  onChange: (value: string) => void
}) {
  const [visible, setVisible] = useState(false)
  const helpId = help ? `${id}-help` : undefined
  return (
    <div className="form-field">
      {help ? (
        <span className="praxis-title">
          <label htmlFor={id}>{label}</label>
          <praxis-tip label={label} text={help} description-id={helpId} />
        </span>
      ) : (
        <label htmlFor={id}>{label}</label>
      )}
      <span className="password-field">
        <Input
          id={id}
          autoComplete={autoComplete}
          aria-describedby={helpId}
          type={visible ? "text" : "password"}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={`${shellMessage(locale, visible ? "auth.hide" : "auth.show")} ${label}`}
          aria-pressed={visible}
          onClick={() => setVisible((current) => !current)}
        >
          {shellMessage(locale, visible ? "auth.hide" : "auth.show")}
        </Button>
      </span>
    </div>
  )
}

function PasswordChangePage({
  session,
  locale,
  onLocaleChange,
  onChanged,
  onLogout,
}: {
  session: IdentitySession
  locale: SupportedLocale
  onLocaleChange: (locale: SupportedLocale) => void
  onChanged: (session: IdentitySession) => void
  onLogout: () => Promise<void>
}) {
  const [currentPassword, setCurrentPassword] = useState("")
  const [newPassword, setNewPassword] = useState("")
  const [confirmation, setConfirmation] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState("")

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!currentPassword || !newPassword) {
      setError(shellMessage(locale, "password.errorRequired"))
      return
    }
    if (newPassword !== confirmation) {
      setError(shellMessage(locale, "password.errorMismatch"))
      return
    }
    if (Array.from(newPassword).length < 8) {
      setError(shellMessage(locale, "password.errorLength"))
      return
    }
    if (newPassword === currentPassword) {
      setError(shellMessage(locale, "password.errorSame"))
      return
    }
    setSubmitting(true)
    setError("")
    try {
      onChanged(await authClient.changePassword(session, currentPassword, newPassword))
    } catch (error) {
      setError(passwordFailureMessage(locale, error))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="login-page">
      <LanguageSelector locale={locale} onChange={onLocaleChange} />
      <aside className="login-story" aria-label={shellMessage(locale, "password.storyAria")}>
        <div className="login-brand"><span className="product-mark" aria-hidden="true">P</span>Praxis</div>
        <div className="login-story-copy">
          <p className="eyebrow">Praxis Security</p>
          <h1>{shellMessage(locale, "password.storyTitle")}</h1>
          <p>{shellMessage(locale, "password.storyDescription")}</p>
        </div>
      </aside>
      <section className="login-panel" aria-labelledby="password-change-title">
        <form className="login-card" onSubmit={submit}>
          <div>
            <div className="security-heading">
              <p className="eyebrow">{shellMessage(locale, "password.eyebrow")}</p>
              <span className="security-status">{shellMessage(locale, "password.required")}</span>
            </div>
            <h2 id="password-change-title">{shellMessage(locale, "password.title")}</h2>
            <p className="muted">{shellMessage(locale, "password.description")}</p>
          </div>
          <div className="account-context">
            <span>{shellMessage(locale, "password.account")}</span>
            <strong>{session.user.email || session.user.name || session.user.user_id}</strong>
          </div>
          {error && <p className="error-banner" role="alert">{error}</p>}
          <PasswordInput id="current-password" label={shellMessage(locale, "password.current")} locale={locale} autoComplete="current-password" value={currentPassword} onChange={setCurrentPassword} />
          <PasswordInput id="new-password" label={shellMessage(locale, "password.next")} help={shellMessage(locale, "password.requirementsDescription")} locale={locale} autoComplete="new-password" value={newPassword} onChange={setNewPassword} />
          <PasswordInput id="confirm-password" label={shellMessage(locale, "password.confirm")} locale={locale} autoComplete="new-password" value={confirmation} onChange={setConfirmation} />
          <div className="form-actions">
            <Button type="submit" disabled={submitting}>{shellMessage(locale, submitting ? "password.updating" : "password.update")}</Button>
            <Button type="button" variant="outline" onClick={() => void onLogout()}>{shellMessage(locale, "account.signOut")}</Button>
          </div>
        </form>
      </section>
    </main>
  )
}

export default function App() {
  const [auth, setAuth] = useState<AuthState>({ kind: "loading" })
  const [locale, setLocale] = useState<SupportedLocale>(() => {
    const resolved = resolveShellLocale()
    document.documentElement.lang = resolved
    return resolved
  })
  const [application] = useState(applicationRequest)
  const [ssoAuthorize] = useState(ssoAuthorizeRequest)
  const [identityCallback] = useState(() => window.location.pathname === "/auth/callback")
  const initialAuthentication = useRef<Promise<IdentitySession> | null>(null)
  const initialLocale = useRef(locale)

  function changeLocale(nextLocale: SupportedLocale) {
    saveShellLocale(nextLocale)
    setLocale(nextLocale)
  }

  async function logout(session: IdentitySession) {
    setAuth({ kind: "signing-out" })
    try {
      await authClient.logout(session)
      setAuth({ kind: "anonymous" })
    } catch {
      setAuth({ kind: "anonymous", message: shellMessage(locale, "auth.errorLogout") })
    }
  }

  useEffect(() => {
    let active = true
    const locale = initialLocale.current
    initialAuthentication.current ??= identityCallback ? completeIdentityCallback(locale) : authClient.refresh()
    const authentication = initialAuthentication.current
    void authentication
      .then((session) => { if (active) setAuth({ kind: "authenticated", session }) })
      .catch((error) => {
        if (!active) return
        if (error instanceof IdentityTenantSelectionRequired) {
          setAuth({ kind: "tenant-selection", memberships: error.memberships, expiresAt: error.expiresAt })
          return
        }
        const message = identityCallback
          ? productMessage(error, shellMessage(locale, "auth.errorCallback"))
          : error instanceof IdentityError && (error.status === 401 || error.status === 403)
            ? undefined
            : shellMessage(locale, "session.restoreFailed")
        setAuth({ kind: "anonymous", message })
      })
      .finally(() => { if (active) initialAuthentication.current = null })
    return () => { active = false }
  }, [identityCallback])

  useEffect(() => {
    if (auth.kind === "authenticated") void reportConsoleObservation(auth.session, "login_shell", "succeeded")
  }, [auth])

  if (auth.kind === "loading" || auth.kind === "signing-out") {
    return <main className="loading-screen" role="status">{shellMessage(locale, auth.kind === "loading" ? "session.restoring" : "session.signingOut")}</main>
  }
  if (auth.kind === "anonymous") {
    return (
      <LoginPage
        initialMessage={auth.message}
        locale={locale}
        onLocaleChange={changeLocale}
        onAuthenticated={(session) => setAuth({ kind: "authenticated", session })}
        onTenantSelection={(selection) => setAuth({ kind: "tenant-selection", memberships: selection.memberships, expiresAt: selection.expiresAt })}
      />
    )
  }
  if (auth.kind === "tenant-selection") {
    return <TenantSelectionPage memberships={auth.memberships} expiresAt={auth.expiresAt} locale={locale} onLocaleChange={changeLocale} onAuthenticated={(session) => setAuth({ kind: "authenticated", session })} />
  }
  if (auth.session.must_change_password) {
    return (
      <PasswordChangePage
        session={auth.session}
        locale={locale}
        onLocaleChange={changeLocale}
        onChanged={(session) => setAuth({ kind: "authenticated", session })}
        onLogout={() => logout(auth.session)}
      />
    )
  }
  if (ssoAuthorize) return <MicroserviceSSOAuthorize query={ssoAuthorize} />
  if (application) return <ApplicationLogin request={application} session={auth.session} />
  return <EnterpriseShell session={auth.session} locale={locale} onLocaleChange={changeLocale} onSessionChanged={(session) => setAuth({ kind: "authenticated", session })} onLogout={() => logout(auth.session)} />
}

function tenantRoleSummary(membership: IdentityTenantMembership, locale: SupportedLocale) {
  const roles = membership.role_keys?.map((role) => tenantRoleLabel(role, locale)).filter(Boolean) ?? []
  return roles.length ? roles.join(locale === "en-US" ? ", " : "、") : membership.default_role ? tenantRoleLabel(membership.default_role, locale) : shellMessage(locale, "role.member")
}

function tenantRoleLabel(role: string, locale: SupportedLocale) {
  const known: Record<string, Parameters<typeof shellMessage>[1]> = {
    console_administrator: "role.administrator",
    administrator: "role.administrator",
    engineer: "role.engineer",
    support: "role.support",
    sales: "role.sales",
    executive: "role.executive",
  }
  return known[role] ? shellMessage(locale, known[role]) : role
}
