import { type FormEvent, type KeyboardEvent as ReactKeyboardEvent, useEffect, useMemo, useRef, useState } from "react"
import { Building2, Check, ChevronDown, KeyRound, LogOut, Menu, Search, ShieldCheck, UserRound, X } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { AccessibleDialog } from "@/components/AccessibleDialog"
import { FailureNotice } from "@/components/SurfaceState"
import { authClient, type IdentitySession, type IdentityTenantMembership } from "@/auth-client"
import { accessibleNavigation, navigationItem, type NavigationGroup, type NavigationGroupKey, type NavigationItem } from "@/navigation"
import { OverviewPage } from "@/pages/OverviewPage"
import { AccessDeniedPage } from "@/pages/PlannedOwnerPage"
import { languageOptions, shellMessage } from "@/locales"
import { mergeSourceNavigation } from "@/modules/navigation"
import { SourceModuleCatalogState, SourceModulePage } from "@/modules/SourceModulePage"
import { useSourceModules, type AuthorizedModuleRoute } from "@/modules/useSourceModules"
import type { SupportedLocale } from "@/modules/contracts"
import { reportConsoleObservation } from "@/monitoring"

function currentRoute() {
  return window.location.hash.replace(/^#\/?/, "").split("?", 1)[0] || "overview"
}

const navigationFocusableSelector = [
  "button:not([disabled])",
  "[href]",
  "[tabindex]:not([tabindex='-1'])",
].join(",")

export function EnterpriseShell({
  session,
  locale,
  onSessionChanged,
  onLocaleChange,
  onLogout,
}: {
  session: IdentitySession
  locale: SupportedLocale
  onSessionChanged: (session: IdentitySession) => void
  onLocaleChange: (locale: SupportedLocale) => void
  onLogout: () => Promise<void>
}) {
  const [route, setRoute] = useState(currentRoute)
  const [navigationOpen, setNavigationOpen] = useState(false)
  const [compactNavigation, setCompactNavigation] = useState(() => typeof window.matchMedia === "function" && window.matchMedia("(max-width: 899px)").matches)
  const [commandOpen, setCommandOpen] = useState(false)
  const [accountOpen, setAccountOpen] = useState(false)
  const [passwordOpen, setPasswordOpen] = useState(false)
  const [currentPassword, setCurrentPassword] = useState("")
  const [newPassword, setNewPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [showCurrentPassword, setShowCurrentPassword] = useState(false)
  const [showNewPassword, setShowNewPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [passwordSubmitting, setPasswordSubmitting] = useState(false)
  const [passwordError, setPasswordError] = useState("")
  const [tenantOpen, setTenantOpen] = useState(false)
  const [tenantSwitching, setTenantSwitching] = useState("")
  const [tenantError, setTenantError] = useState<unknown>(null)
  const [query, setQuery] = useState("")
  const [expandedGroups, setExpandedGroups] = useState<Set<NavigationGroupKey>>(() => new Set(["overview"]))
  const commandContainer = useRef<HTMLDivElement>(null)
  const commandTrigger = useRef<HTMLButtonElement>(null)
  const commandInput = useRef<HTMLInputElement>(null)
  const commandResults = useRef<HTMLDivElement>(null)
  const menuToggle = useRef<HTMLButtonElement>(null)
  const navigation = useRef<HTMLElement>(null)
  const accountTrigger = useRef<HTMLButtonElement>(null)
  const accountPopover = useRef<HTMLDivElement>(null)
  const sourceModules = useSourceModules(session)
  const baseGroups = useMemo(() => accessibleNavigation(session.default_role, session.permissions, locale), [locale, session.default_role, session.permissions])
  const groups = useMemo(
    () => mergeSourceNavigation(baseGroups, sourceModules.modules, locale, sourceModules.capabilities),
    [baseGroups, locale, sourceModules.capabilities, sourceModules.modules],
  )
  const items = useMemo(() => groups.flatMap((group) => group.items), [groups])
  const current = items.find((item) => item.key === route) ?? navigationItem(route, locale) ?? navigationItem("overview", locale)!
  const accountSecurityAvailable = sourceModules.routes.has("/identity/account-security")
  const displayName = session.user.name || session.user.email || shellMessage(locale, "role.member")
  const roles = roleSummary(session, locale)
  const tenantMemberships = session.tenant_memberships ?? []
  const currentTenant = tenantMemberships.find((membership) => membership.tenant_id === session.tenant_id)
  const tenantLabel = currentTenant?.label || shellMessage(locale, "organization.defaultName")
  const mobileItems = ["overview"]
    .map((key) => items.find((item) => item.key === key))
    .filter((item): item is NavigationItem => Boolean(item))

  useEffect(() => {
    if (!sourceModules.routes.has(`/${route}`)) void reportConsoleObservation(session, "page_availability", "succeeded")
  }, [route, session, sourceModules.routes])

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return
    const media = window.matchMedia("(max-width: 899px)")
    const update = () => {
      setCompactNavigation(media.matches)
      if (!media.matches) setNavigationOpen(false)
    }
    update()
    media.addEventListener("change", update)
    return () => media.removeEventListener("change", update)
  }, [])

  useEffect(() => {
    if (!compactNavigation || !navigationOpen) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = "hidden"
    const frame = window.requestAnimationFrame(() => {
      navigation.current?.querySelector<HTMLElement>(navigationFocusableSelector)?.focus()
    })
    function containFocus(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault()
        setNavigationOpen(false)
        return
      }
      if (event.key !== "Tab" || !navigation.current) return
      const focusable = Array.from(navigation.current.querySelectorAll<HTMLElement>(navigationFocusableSelector))
        .filter((element) => element.offsetParent !== null)
      if (!focusable.length) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener("keydown", containFocus)
    return () => {
      window.cancelAnimationFrame(frame)
      document.removeEventListener("keydown", containFocus)
      document.body.style.overflow = previousOverflow
      menuToggle.current?.focus()
    }
  }, [compactNavigation, navigationOpen])

  useEffect(() => {
    const activeGroup = groups.find((group) => group.items.some((item) => item.key === route))
    if (!activeGroup) return
    setExpandedGroups((currentGroups) => currentGroups.has(activeGroup.key) ? currentGroups : new Set([...currentGroups, activeGroup.key]))
  }, [groups, route])

  useEffect(() => {
    const updateRoute = () => {
      setRoute(currentRoute())
      setNavigationOpen(false)
      window.scrollTo({ top: 0 })
    }
    window.addEventListener("hashchange", updateRoute)
    return () => window.removeEventListener("hashchange", updateRoute)
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault()
        setCommandOpen(true)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [])

  useEffect(() => {
    if (!commandOpen) {
      setQuery("")
      return
    }
    const frame = window.requestAnimationFrame(() => commandInput.current?.focus())
    function closeSearch(restoreFocus: boolean) {
      setCommandOpen(false)
      if (restoreFocus) window.requestAnimationFrame(() => commandTrigger.current?.focus())
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault()
        closeSearch(true)
      }
    }
    function onPointerDown(event: PointerEvent) {
      if (!(event.target instanceof Node)) return
      if (commandContainer.current?.contains(event.target)) return
      closeSearch(false)
    }
    function onFocusIn(event: FocusEvent) {
      if (!(event.target instanceof Node)) return
      if (commandContainer.current?.contains(event.target)) return
      closeSearch(false)
    }
    document.addEventListener("keydown", onKeyDown)
    document.addEventListener("pointerdown", onPointerDown)
    document.addEventListener("focusin", onFocusIn)
    return () => {
      window.cancelAnimationFrame(frame)
      document.removeEventListener("keydown", onKeyDown)
      document.removeEventListener("pointerdown", onPointerDown)
      document.removeEventListener("focusin", onFocusIn)
    }
  }, [commandOpen])

  useEffect(() => {
    if (!accountOpen) return
    const frame = window.requestAnimationFrame(() => accountPopover.current?.querySelector<HTMLElement>("[role='menuitem'], [role='menuitemradio']")?.focus())
    const menuItems = () => Array.from(accountPopover.current?.querySelectorAll<HTMLElement>("[role='menuitem']:not([disabled]), [role='menuitemradio']:not([disabled])") ?? [])
    function closeAccountMenu(restoreFocus: boolean) {
      setAccountOpen(false)
      if (restoreFocus) window.requestAnimationFrame(() => accountTrigger.current?.focus())
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault()
        closeAccountMenu(true)
        return
      }
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return
      const items = menuItems()
      if (!items.length) return
      event.preventDefault()
      const current = items.indexOf(document.activeElement as HTMLElement)
      const next = event.key === "Home" ? 0
        : event.key === "End" ? items.length - 1
          : event.key === "ArrowDown" ? (current + 1 + items.length) % items.length
            : (current - 1 + items.length) % items.length
      items[next]?.focus()
    }
    function onPointerDown(event: PointerEvent) {
      if (!(event.target instanceof Node)) return
      if (accountTrigger.current?.contains(event.target) || accountPopover.current?.contains(event.target)) return
      closeAccountMenu(false)
    }
    function onFocusIn(event: FocusEvent) {
      if (!(event.target instanceof Node)) return
      if (accountTrigger.current?.contains(event.target) || accountPopover.current?.contains(event.target)) return
      closeAccountMenu(false)
    }
    document.addEventListener("keydown", onKeyDown)
    document.addEventListener("pointerdown", onPointerDown)
    document.addEventListener("focusin", onFocusIn)
    return () => {
      window.cancelAnimationFrame(frame)
      document.removeEventListener("keydown", onKeyDown)
      document.removeEventListener("pointerdown", onPointerDown)
      document.removeEventListener("focusin", onFocusIn)
    }
  }, [accountOpen])

  function openPasswordDialog() {
    setAccountOpen(false)
    setCurrentPassword("")
    setNewPassword("")
    setConfirmPassword("")
    setShowCurrentPassword(false)
    setShowNewPassword(false)
    setShowConfirmPassword(false)
    setPasswordError("")
    setPasswordOpen(true)
  }

  async function submitPasswordChange(event: FormEvent) {
    event.preventDefault()
    if (!currentPassword || !newPassword) {
      setPasswordError(shellMessage(locale, "password.errorRequired"))
      return
    }
    if (newPassword !== confirmPassword) {
      setPasswordError(shellMessage(locale, "password.errorMismatch"))
      return
    }
    if (Array.from(newPassword).length < 8) {
      setPasswordError(shellMessage(locale, "password.errorLength"))
      return
    }
    if (newPassword === currentPassword) {
      setPasswordError(shellMessage(locale, "password.errorSame"))
      return
    }
    setPasswordSubmitting(true)
    setPasswordError("")
    try {
      const updated = await authClient.changePassword(session, currentPassword, newPassword)
      onSessionChanged(updated)
      setPasswordOpen(false)
    } catch {
      setPasswordError(shellMessage(locale, "password.errorUpdate"))
    } finally {
      setPasswordSubmitting(false)
    }
  }

  function navigate(key: string) {
    window.location.hash = key
    setCommandOpen(false)
    setNavigationOpen(false)
  }

  async function switchTenant(membership: IdentityTenantMembership) {
    if (membership.tenant_id === session.tenant_id) return
    setTenantSwitching(membership.tenant_id)
    setTenantError(null)
    try {
      onSessionChanged(await authClient.selectTenant(membership.tenant_id, session))
      setTenantOpen(false)
    } catch (cause) {
      setTenantError(cause)
    } finally {
      setTenantSwitching("")
    }
  }

  function toggleGroup(key: NavigationGroupKey) {
    setExpandedGroups((currentGroups) => {
      const next = new Set(currentGroups)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  function changeLocale(nextLocale: SupportedLocale) {
    onLocaleChange(nextLocale)
  }

  function focusCommandResult(direction: 1 | -1, current?: HTMLButtonElement) {
    const buttons = Array.from(commandResults.current?.querySelectorAll<HTMLButtonElement>("button:not([disabled])") ?? [])
    if (!buttons.length) return
    const currentIndex = current ? buttons.indexOf(current) : -1
    const nextIndex = currentIndex < 0
      ? direction > 0 ? 0 : buttons.length - 1
      : (currentIndex + direction + buttons.length) % buttons.length
    buttons[nextIndex]?.focus()
  }

  function onCommandInputKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return
    event.preventDefault()
    focusCommandResult(event.key === "ArrowDown" ? 1 : -1)
  }

  function onCommandResultKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault()
      focusCommandResult(event.key === "ArrowDown" ? 1 : -1, event.currentTarget)
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault()
      const buttons = Array.from(commandResults.current?.querySelectorAll<HTMLButtonElement>("button:not([disabled])") ?? [])
      buttons[event.key === "Home" ? 0 : buttons.length - 1]?.focus()
    }
  }

  const groupForItem = (item: NavigationItem) => groups.find((group) => group.items.some((candidate) => candidate.key === item.key))
  const commandItems = items.filter((item) => {
    const searchable = `${item.label} ${groupForItem(item)?.label ?? ""}`.toLocaleLowerCase(locale)
    return !query.trim() || searchable.includes(query.trim().toLocaleLowerCase(locale))
  })

  return (
    <div className="enterprise-shell">
      <aside
        ref={navigation}
        id="primary-navigation"
        className={navigationOpen ? "enterprise-sidebar is-open" : "enterprise-sidebar"}
        aria-label={shellMessage(locale, "navigation.aria")}
        aria-hidden={compactNavigation && !navigationOpen ? true : undefined}
        aria-modal={compactNavigation && navigationOpen ? true : undefined}
        inert={compactNavigation && !navigationOpen ? true : undefined}
        role={compactNavigation && navigationOpen ? "dialog" : undefined}
      >
        <div className="sidebar-brand"><span className="brand-mark">P</span><div><strong>{shellMessage(locale, "product.name")}</strong><small>{shellMessage(locale, "product.subtitle")}</small></div><Button className="sidebar-close hidden max-[899px]:inline-flex" variant="ghost" size="icon" aria-label={shellMessage(locale, "navigation.close")} onClick={() => setNavigationOpen(false)}><X /></Button></div>
        {tenantMemberships.length > 1
          ? <Button unstyled type="button" className="enterprise-switcher" aria-label={shellMessage(locale, "organization.switchAria", { organization: tenantLabel })} onClick={() => { setTenantError(null); setTenantOpen(true) }}><span><Building2 /></span><div><strong>{tenantLabel}</strong><small>{roles}</small></div><ChevronDown /></Button>
          : <div className="enterprise-switcher" aria-label={shellMessage(locale, "organization.currentAria")}><span><Building2 /></span><div><strong>{tenantLabel}</strong><small>{roles}</small></div></div>}
        <nav className="sidebar-scroll">
          {groups.map((group) => { const expanded = expandedGroups.has(group.key); return <section className="navigation-group" key={group.key}><Button unstyled type="button" className="navigation-group-trigger" aria-expanded={expanded} onClick={() => toggleGroup(group.key)}><span>{group.label}</span><ChevronDown /></Button>{expanded && <div className="navigation-group-links">{group.items.map((item) => {
            const Icon = item.icon
            return <a key={item.key} href={`#${item.key}`} aria-current={route === item.key ? "page" : undefined}><Icon /><span>{item.label}</span>{item.status === "planned" && <small>{shellMessage(locale, "navigation.planned")}</small>}</a>
          })}</div>}</section> })}
        </nav>
      </aside>

      {navigationOpen && <Button unstyled type="button" className="navigation-scrim" aria-label={shellMessage(locale, "navigation.close")} onClick={() => setNavigationOpen(false)} />}

      <div className="enterprise-main">
        <header className="enterprise-topbar">
          <Button ref={menuToggle} className="menu-toggle hidden max-[899px]:inline-flex" variant="ghost" size="icon" aria-label={shellMessage(locale, "navigation.open")} aria-controls="primary-navigation" aria-expanded={navigationOpen} onClick={() => setNavigationOpen(true)}><Menu /></Button>
          <div className="breadcrumb"><span>{tenantLabel}</span><strong>{current.label}</strong></div>
          <div className="topbar-actions">
            <div ref={commandContainer} className={commandOpen ? "topbar-search is-open" : "topbar-search"}>
              {!commandOpen ? (
                <Button
                  unstyled
                  ref={commandTrigger}
                  className="command-trigger"
                  type="button"
                  aria-label={shellMessage(locale, "search.trigger")}
                  title={shellMessage(locale, "search.trigger")}
                  aria-expanded={false}
                  onClick={() => setCommandOpen(true)}
                >
                  <Search aria-hidden="true" />
                </Button>
              ) : (
                <div className="topbar-search-expanded" role="dialog" aria-label={shellMessage(locale, "search.dialog")}>
                  <label className="topbar-search-field">
                    <Search aria-hidden="true" />
                    <Input
                      unstyled
                      ref={commandInput}
                      aria-label={shellMessage(locale, "search.trigger")}
                      aria-controls="command-search-results"
                      aria-describedby="command-search-status"
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      onKeyDown={onCommandInputKeyDown}
                      placeholder={shellMessage(locale, "search.trigger")}
                    />
                    <kbd>ESC</kbd>
                  </label>
                  <p id="command-search-status" className="sr-only" role="status" aria-live="polite">{query.trim() ? shellMessage(locale, "search.statusResults", { count: commandItems.length }) : shellMessage(locale, "search.statusPrompt")}</p>
                  <div ref={commandResults} id="command-search-results" className="command-results command-results-popover">
                    {commandItems.length > 0 && <h3>{shellMessage(locale, "search.resultsTitle")}</h3>}
                    {commandItems.map((item) => { const Icon = item.icon; return <Button unstyled key={item.key} type="button" onKeyDown={onCommandResultKeyDown} onClick={() => navigate(item.key)}><span><Icon /></span><div><strong>{item.label}</strong><small>{groupForItem(item)?.label}</small></div>{item.status === "planned" && <em>{shellMessage(locale, "navigation.planned")}</em>}</Button> })}
                    {!commandItems.length && <p>{shellMessage(locale, "search.empty")}</p>}
                  </div>
                </div>
              )}
            </div>
            <div className="account-menu">
              <Button unstyled ref={accountTrigger} className="account-trigger" type="button" aria-label={shellMessage(locale, "account.trigger")} aria-haspopup="menu" aria-controls="account-popover" aria-expanded={accountOpen} onClick={() => setAccountOpen((open) => !open)}><span>{displayName.slice(0, 1).toUpperCase()}</span><div><strong>{displayName}</strong><small>{roles}</small></div><ChevronDown /></Button>
              {accountOpen && <div ref={accountPopover} id="account-popover" className="account-popover" role="menu" aria-label={shellMessage(locale, "account.menu")}>
                <div className="account-profile" role="presentation"><UserRound /><span><strong>{displayName}</strong><small>{session.user.email ?? roles}</small></span></div>
                {accountSecurityAvailable && <Button unstyled type="button" role="menuitem" onClick={() => { setAccountOpen(false); navigate("identity/account-security") }}><ShieldCheck />{shellMessage(locale, "account.security")}</Button>}
                <Button unstyled type="button" role="menuitem" onClick={openPasswordDialog}><KeyRound />{shellMessage(locale, "account.changePassword")}</Button>
                <div className="account-language" role="presentation">
                  <span>{shellMessage(locale, "account.language")}</span>
                  <div>{languageOptions.map((option) => <Button unstyled type="button" key={option.locale} lang={option.locale} role="menuitemradio" aria-checked={option.locale === locale} onClick={() => changeLocale(option.locale)}>{option.label}{option.locale === locale && <Check />}</Button>)}</div>
                </div>
                <Button unstyled type="button" role="menuitem" className="is-danger" disabled={Boolean(tenantSwitching)} onClick={() => void onLogout()}><LogOut />{shellMessage(locale, "account.signOut")}</Button>
              </div>}
            </div>
          </div>
        </header>
        <main className={`enterprise-content${sourceModules.routes.has(`/${route}`) ? " enterprise-content-native" : ""}`}>{tenantSwitching
          ? <div className="source-module-state" role="status">{shellMessage(locale, "tenant.switching")}</div>
          : renderPage(
          route,
          session,
          navigate,
          items.some((item) => item.key === route),
          sourceModules.routes.get(`/${route}`),
          sourceModules.status,
          sourceModules.retry,
          locale,
          groups,
          displayName,
          tenantLabel,
        )}</main>
      </div>

      <nav className="mobile-taskbar" aria-label={shellMessage(locale, "navigation.mobile")}>
        {mobileItems.map((item) => { const Icon = item.icon; return <a key={item.key} href={`#${item.key}`} aria-current={route === item.key ? "page" : undefined}><Icon /><span>{item.label}</span></a> })}
        <Button unstyled type="button" aria-label={shellMessage(locale, "navigation.open")} aria-controls="primary-navigation" aria-expanded={navigationOpen} onClick={() => setNavigationOpen(true)}><Menu /><span>{shellMessage(locale, "navigation.all")}</span></Button>
      </nav>

      {passwordOpen && (
        <AccessibleDialog
          ariaLabel={shellMessage(locale, "password.dialogTitle")}
          className="editor-dialog password-change-dialog"
          onClose={() => setPasswordOpen(false)}
        >
          <header>
            <div>
              <p className="page-eyebrow">{shellMessage(locale, "password.eyebrow")}</p>
              <h2>{shellMessage(locale, "password.dialogTitle")}</h2>
            </div>
            <Button variant="ghost" size="icon" aria-label={shellMessage(locale, "password.dialogClose")} onClick={() => setPasswordOpen(false)}>
              <X />
            </Button>
          </header>
          <form onSubmit={submitPasswordChange} className="password-dialog-form">
            <p className="muted">{shellMessage(locale, "password.dialogDescription")}</p>
            {passwordError && <p className="error-banner" role="alert">{passwordError}</p>}
            <div className="form-field">
              <label htmlFor="shell-current-password">{shellMessage(locale, "password.dialogCurrent")}</label>
              <span className="password-field">
                <Input
                  id="shell-current-password"
                  autoComplete="current-password"
                  type={showCurrentPassword ? "text" : "password"}
                  value={currentPassword}
                  onChange={(event) => setCurrentPassword(event.target.value)}
                />
                <Button type="button" variant="ghost" size="sm" onClick={() => setShowCurrentPassword((visible) => !visible)}>
                  {shellMessage(locale, showCurrentPassword ? "auth.hide" : "auth.show")}
                </Button>
              </span>
            </div>
            <div className="form-field">
              <label htmlFor="shell-new-password">{shellMessage(locale, "password.next")}</label>
              <span className="password-field">
                <Input
                  id="shell-new-password"
                  autoComplete="new-password"
                  type={showNewPassword ? "text" : "password"}
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                />
                <Button type="button" variant="ghost" size="sm" onClick={() => setShowNewPassword((visible) => !visible)}>
                  {shellMessage(locale, showNewPassword ? "auth.hide" : "auth.show")}
                </Button>
              </span>
            </div>
            <div className="form-field">
              <label htmlFor="shell-confirm-password">{shellMessage(locale, "password.confirm")}</label>
              <span className="password-field">
                <Input
                  id="shell-confirm-password"
                  autoComplete="new-password"
                  type={showConfirmPassword ? "text" : "password"}
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                />
                <Button type="button" variant="ghost" size="sm" onClick={() => setShowConfirmPassword((visible) => !visible)}>
                  {shellMessage(locale, showConfirmPassword ? "auth.hide" : "auth.show")}
                </Button>
              </span>
            </div>
            <div className="password-guidance">
              <strong>{shellMessage(locale, "password.requirementsTitle")}</strong>
              <span>{shellMessage(locale, "password.requirementsDescription")}</span>
            </div>
            <footer>
              <Button type="button" variant="outline" onClick={() => setPasswordOpen(false)}>
                {shellMessage(locale, "password.dialogCancel")}
              </Button>
              <Button type="submit" disabled={passwordSubmitting}>
                {shellMessage(locale, passwordSubmitting ? "password.updating" : "password.dialogSubmit")}
              </Button>
            </footer>
          </form>
        </AccessibleDialog>
      )}
      {tenantOpen && <AccessibleDialog ariaLabel={shellMessage(locale, "tenant.title")} className="editor-dialog tenant-switch-dialog" onClose={() => setTenantOpen(false)}><header><div><p className="page-eyebrow">{shellMessage(locale, "tenant.eyebrow")}</p><h2>{shellMessage(locale, "tenant.title")}</h2></div><Button variant="ghost" size="icon" aria-label={shellMessage(locale, "tenant.close")} onClick={() => setTenantOpen(false)}><X /></Button></header><p className="muted">{shellMessage(locale, "tenant.description")}</p>{tenantError != null && <FailureNotice cause={tenantError} locale={locale} fallback={shellMessage(locale, "tenant.switchFailed")} />}<div className="tenant-membership-list">{tenantMemberships.map((membership) => { const active = membership.tenant_id === session.tenant_id; return <Button unstyled key={membership.tenant_id} type="button" disabled={active || Boolean(tenantSwitching)} aria-current={active ? "true" : undefined} onClick={() => void switchTenant(membership)}><span><Building2 /></span><div><strong>{membership.label}</strong><small>{tenantMembershipRoles(membership, locale)}</small></div>{active ? <Check /> : tenantSwitching === membership.tenant_id ? <span className="loading-dot" /> : <ChevronDown />}</Button> })}</div></AccessibleDialog>}
    </div>
  )
}

function renderPage(
  route: string,
  session: IdentitySession,
  navigate: (key: string) => void,
  accessible: boolean,
  sourceModule: AuthorizedModuleRoute | undefined,
  moduleCatalogStatus: "loading" | "ready" | "failed",
  retryModuleCatalog: () => void,
  locale: SupportedLocale,
  groups: NavigationGroup[],
  displayName: string,
  tenantLabel: string,
) {
  if (route === "overview") return <OverviewPage groups={groups} onNavigate={navigate} locale={locale} displayName={displayName} organization={tenantLabel} catalogStatus={moduleCatalogStatus} retryCatalog={retryModuleCatalog} />
  if (sourceModule) return <SourceModulePage module={sourceModule.module} route={sourceModule.route} session={session} locale={locale} />
  if (!accessible && moduleCatalogStatus !== "ready") {
    return <SourceModuleCatalogState locale={locale} failed={moduleCatalogStatus === "failed"} retry={retryModuleCatalog} />
  }
  if (!accessible) return <AccessDeniedPage locale={locale} />
  return <AccessDeniedPage locale={locale} />
}

function roleLabel(role: string, locale: SupportedLocale) {
  const known: Record<string, Parameters<typeof shellMessage>[1]> = {
    administrator: "role.administrator",
    console_administrator: "role.administrator",
    engineer: "role.engineer",
    support: "role.support",
    sales: "role.sales",
    executive: "role.executive",
  }
  return known[role] ? shellMessage(locale, known[role]) : role
}

function roleSummary(session: IdentitySession, locale: SupportedLocale) {
  const labels = (session.roles ?? [])
    .map((role) => role.label?.trim() || roleLabel(role.key, locale))
    .filter((label, index, values) => label && values.indexOf(label) === index)
  return labels.length ? labels.join(locale === "en-US" ? ", " : "、") : roleLabel(session.default_role, locale)
}

function tenantMembershipRoles(membership: IdentityTenantMembership, locale: SupportedLocale) {
  const labels = (membership.role_keys ?? []).map((role) => roleLabel(role, locale))
  return labels.length ? labels.join(locale === "en-US" ? ", " : "、") : membership.default_role ? roleLabel(membership.default_role, locale) : shellMessage(locale, "role.member")
}
