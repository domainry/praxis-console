import { StrictMode } from "react"
import { cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import App from "./App"

const { fetchRequest } = vi.hoisted(() => {
  const fetchRequest = vi.fn<typeof globalThis.fetch>()
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => fetchRequest(input, init))
  return { fetchRequest }
})

function emptyModuleCatalog() {
  return Response.json({
    schema: "praxis-console-module-catalog-v1",
    revision: "test",
    shell_contract: "praxis-console-shell-v1",
    modules: [],
  })
}

const loginSession = {
  session_id: "session-1",
  tenant_id: "tenant-1",
  access_token: "token-1",
  default_role: "administrator",
  roles: [
    { role_id: "role-admin", key: "administrator", label: "管理员" },
    { role_id: "role-engineer", key: "engineer", label: "工程师" },
  ],
  user: { user_id: "user-1", name: "测试管理员" },
}

beforeEach(() => {
  window.history.replaceState(null, "", "/")
  window.localStorage.setItem("praxis.console.locale", "zh-CN")
})

afterEach(() => {
  cleanup()
  window.localStorage.clear()
  window.sessionStorage.clear()
  fetchRequest.mockReset()
})

describe("runnable frontend foundation", () => {
  const providerLoginKey = "praxis.identity.provider_login"
  const loginReturnURL = () => `${window.location.origin}/auth/callback`

  it("completes one enterprise callback under Strict Mode and clears its one-time data", async () => {
    window.history.replaceState(null, "", "/auth/callback?code=fixture-code&state=browser-state")
    window.sessionStorage.setItem(providerLoginKey, JSON.stringify({ provider: "corporate_oidc", state: "browser-state", returnURL: loginReturnURL() }))
    fetchRequest.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input)
      if (path.endsWith("/api/auth/code/exchange")) {
        expect(JSON.parse(String(init?.body))).toEqual({ code: "fixture-code", return_url: loginReturnURL() })
        expect(window.location.search).toBe("")
        expect(window.sessionStorage.getItem(providerLoginKey)).toBeNull()
        return Response.json(loginSession)
      }
      if (path.endsWith("/api/console/modules")) return emptyModuleCatalog()
      return new Response(null, { status: 204 })
    })
    render(<StrictMode><App /></StrictMode>)
    expect(await screen.findByRole("heading", { name: "当前没有可用的管理功能" })).toBeInTheDocument()
    expect(fetchRequest.mock.calls.filter(([input]) => String(input).endsWith("/api/auth/code/exchange"))).toHaveLength(1)
    expect(window.location.pathname).toBe("/")
  })

  it.each([
    ["state=expired-state&code=fixture-code", "企业登录状态不匹配"],
    ["state=browser-state&state=other-state&code=fixture-code", "企业登录回调缺少 state"],
    ["state=browser-state&code=fixture-code&code=other-code", "企业登录回调缺少一次性授权码"],
    ["state=browser-state&error=fixture-diagnostic", "企业身份提供方拒绝了登录"],
  ])("requires an unambiguous callback before opening a session (%s)", async (query, message) => {
    window.history.replaceState(null, "", `/auth/callback?${query}`)
    window.sessionStorage.setItem(providerLoginKey, JSON.stringify({ provider: "corporate_oidc", state: "browser-state", returnURL: loginReturnURL() }))
    render(<App />)
    expect(await screen.findByRole("alert")).toHaveTextContent(message)
    expect(window.location.search).toBe("")
    expect(window.sessionStorage.getItem(providerLoginKey)).toBeNull()
    expect(fetchRequest).not.toHaveBeenCalled()
  })

  it("finds enterprise sign-in options by domain from the login page", async () => {
    const requests: Array<{ url: string; body: unknown }> = []
    fetchRequest.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const body = init?.body ? JSON.parse(String(init.body)) : undefined
      requests.push({ url, body })
      if (url.endsWith("/api/auth/providers/discover")) {
        return Response.json(body.enterprise_domain === "firm.example.com"
          ? [{ key: "firm_saml", label: "Firm SSO", type: "saml", enabled: true }]
          : [])
      }
      return new Response("{}", { status: 401 })
    })
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole("button", { name: "企业登录" }))
    expect(screen.queryByLabelText("密码")).not.toBeInTheDocument()
    const domain = screen.getByRole("textbox", { name: "企业域名" })
    expect(domain).toHaveFocus()
    await user.type(domain, "firm.example.com")
    await user.click(screen.getByRole("button", { name: "查找登录方式" }))
    expect(await screen.findByRole("button", { name: "Firm SSO" })).toBeInTheDocument()
    expect(requests.find(({ url }) => url.endsWith("/api/auth/providers/discover"))?.body).toEqual({ enterprise_domain: "firm.example.com" })
    await user.clear(domain)
    expect(screen.queryByRole("button", { name: "Firm SSO" })).not.toBeInTheDocument()
    await user.type(domain, "unknown.example.com")
    await user.click(screen.getByRole("button", { name: "查找登录方式" }))
    expect(await screen.findByRole("status")).toHaveTextContent("该域名暂无可用的企业登录方式")
    await user.click(screen.getByRole("button", { name: "使用密码登录" }))
    expect(screen.getByLabelText("密码")).toBeInTheDocument()
  })

  it("consumes one-time Tenant selection and atomically switches the live enterprise session", async () => {
    const requests: Array<{ url: string; init?: RequestInit }> = []
    const memberships = [
      { tenant_id: "tenant-north", user_id: "user-north", label: "北方企业", default_role: "engineer", role_keys: ["engineer"] },
      { tenant_id: "tenant-south", user_id: "user-south", label: "南方企业", default_role: "administrator", role_keys: ["administrator"] },
    ]
    let tenantSelections = 0
    fetchRequest.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      requests.push({ url, init })
      if (url.endsWith("/api/auth/refresh")) return new Response("{}", { status: 401 })
      if (url.endsWith("/api/auth/login")) return Response.json({
        status: "tenant_selection_required",
        tenant_memberships: memberships,
        expires_at: "2030-01-01T00:00:00Z",
      })
      if (url.endsWith("/api/auth/session/tenant")) {
        tenantSelections += 1
        const tenantID = JSON.parse(String(init?.body)).tenant_id as string
        return Response.json({
          ...loginSession,
          session_id: `session-${tenantSelections}`,
          tenant_id: tenantID,
          access_token: tenantID === "tenant-north" ? "token-north" : "token-south",
          tenant_memberships: memberships,
        })
      }
      if (url.endsWith("/api/console/modules")) return emptyModuleCatalog()
      return new Response("{}", { status: 404 })
    })
    const user = userEvent.setup()
    render(<App />)

    await screen.findByRole("heading", { name: "登录 Praxis" })
    await user.type(screen.getByLabelText("登录账号"), "multi@example.com")
    await user.type(screen.getByLabelText("密码"), "secret")
    await user.click(screen.getByRole("button", { name: "登录" }))

    expect(await screen.findByRole("heading", { name: "选择企业" })).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /北方企业/ }))
    expect(await screen.findByRole("button", { name: "切换企业，当前为 北方企业" })).toBeInTheDocument()

    const selectionRequests = requests.filter(({ url }) => url.endsWith("/api/auth/session/tenant"))
    expect(JSON.parse(String(selectionRequests[0]?.init?.body))).toEqual({ tenant_id: "tenant-north" })
    expect(new Headers(selectionRequests[0]?.init?.headers).has("Authorization")).toBe(false)

    await user.click(screen.getByRole("button", { name: "切换企业，当前为 北方企业" }))
    await user.click(screen.getByRole("button", { name: /南方企业/ }))
    expect(await screen.findByRole("button", { name: "切换企业，当前为 南方企业" })).toBeInTheDocument()

    const switchRequests = requests.filter(({ url }) => url.endsWith("/api/auth/session/tenant"))
    expect(JSON.parse(String(switchRequests[1]?.init?.body))).toEqual({ tenant_id: "tenant-south" })
    expect(new Headers(switchRequests[1]?.init?.headers).get("Authorization")).toBe("Bearer token-north")
  })

  it("logs in through Identity and exposes working shell controls", async () => {
    const requests: string[] = []
    fetchRequest.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input)
      requests.push(url)
      if (url.endsWith("/api/auth/refresh")) return new Response("{}", { status: 401 })
      if (url.endsWith("/api/auth/login")) return Response.json(loginSession)
      if (url.endsWith("/api/console/modules")) return emptyModuleCatalog()
      if (url.endsWith("/api/auth/logout")) return new Response(null, { status: 204 })
      return new Response("{}", { status: 404 })
    })
    const user = userEvent.setup()
    render(<App />)

    await screen.findByRole("heading", { name: "登录 Praxis" })
    await user.type(screen.getByLabelText("登录账号"), "admin@example.com")
    await user.type(screen.getByLabelText("密码"), "secret")
    await user.click(screen.getByRole("button", { name: "登录" }))

    expect(await screen.findByRole("heading", { name: "当前没有可用的管理功能" })).toBeInTheDocument()
    expect(await screen.findByText("当前没有可用的管理功能")).toBeInTheDocument()
    expect(screen.queryByText(/Source Owner|BFF|31800|tenant-1/)).not.toBeInTheDocument()
    const commandTrigger = screen.getByRole("button", { name: /搜索管理功能/ })
    await user.click(commandTrigger)
    const commandInput = screen.getByRole("textbox", { name: "搜索管理功能" })
    await waitFor(() => expect(commandInput).toHaveFocus())
    expect(within(screen.getByRole("dialog")).getByRole("status")).toHaveTextContent("搜任务，如邀请成员、查余额")
    await user.keyboard("{ArrowDown}")
    expect(within(screen.getByRole("dialog")).queryByRole("button", { name: /企业概览/ })).not.toBeInTheDocument()
    await user.keyboard("{Escape}")
    await waitFor(() => expect(screen.getByRole("button", { name: /搜索管理功能/ })).toHaveFocus())
    const header = screen.getByRole("button", { name: /搜索管理功能/ }).closest("header")!
    const navigation = within(header).getByRole("button", { name: "打开导航" })
    expect(navigation).toHaveClass("menu-toggle", "hidden", "max-[899px]:inline-flex")
    expect(screen.getByRole("button", { name: "关闭导航" })).toHaveClass("sidebar-close", "hidden", "max-[899px]:inline-flex")
    await user.click(navigation)
    expect(navigation).toHaveAttribute("aria-expanded", "true")
    const accountMenu = screen.getByRole("button", { name: "个人中心" })
    await user.click(accountMenu)
    expect(screen.queryByRole("menuitem", { name: "账号安全" })).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole("menuitem", { name: "修改密码" })).toHaveFocus())
    await user.keyboard("{End}")
    expect(screen.getByRole("menuitem", { name: "退出登录" })).toHaveFocus()
    await user.keyboard("{Escape}")
    await waitFor(() => expect(accountMenu).toHaveFocus())
    await user.click(accountMenu)
    await user.click(screen.getByRole("menuitem", { name: "修改密码" }))
    const passwordDialog = await screen.findByRole("dialog", { name: "修改密码" })
    expect(within(passwordDialog).getByLabelText("当前密码")).toBeInTheDocument()
    await user.click(within(passwordDialog).getByRole("button", { name: "取消" }))
    await user.click(accountMenu)
    await user.click(screen.getByRole("menuitem", { name: "退出登录" }))
    await waitFor(() => expect(screen.getByRole("heading", { name: "登录 Praxis" })).toBeInTheDocument())
    expect(requests).toEqual(expect.arrayContaining(["/api/auth/refresh", "/api/auth/login", "/api/console/modules", "/api/auth/logout"]))
  })

  it("forces the initial password change through the authenticated Identity endpoint", async () => {
    const requests: Array<{ url: string; init?: RequestInit }> = []
    fetchRequest.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      requests.push({ url, init })
      if (url.endsWith("/api/auth/refresh")) return new Response("{}", { status: 401 })
      if (url.endsWith("/api/auth/login")) return Response.json({ ...loginSession, must_change_password: true })
      if (url.endsWith("/api/auth/change-password")) return Response.json({ ...loginSession, must_change_password: false })
      if (url.endsWith("/api/console/modules")) return emptyModuleCatalog()
      return new Response("{}", { status: 404 })
    })
    const user = userEvent.setup()
    render(<App />)

    await screen.findByRole("heading", { name: "登录 Praxis" })
    await user.type(screen.getByLabelText("登录账号"), "admin@example.com")
    await user.type(screen.getByLabelText("密码"), "Initial@2026")
    await user.click(screen.getByRole("button", { name: "登录" }))

    expect(await screen.findByRole("heading", { name: "更新密码后继续" })).toBeInTheDocument()
    await user.type(screen.getByLabelText("当前初始化密码"), "Initial@2026")
    await user.type(screen.getByLabelText("新密码", { exact: true }), "Changed@2026")
    await user.type(screen.getByLabelText("确认新密码"), "Changed@2026")
    await user.click(screen.getByRole("button", { name: "更新密码并继续" }))

    expect(await screen.findByRole("heading", { name: "当前没有可用的管理功能" })).toBeInTheDocument()
    const change = requests.find(({ url }) => url.endsWith("/api/auth/change-password"))
    expect(change?.init?.method).toBe("POST")
    expect(new Headers(change?.init?.headers).get("Authorization")).toBe("Bearer token-1")
    expect(new Headers(change?.init?.headers).get("X-Tenant-ID")).toBe("tenant-1")
    expect(new Headers(change?.init?.headers).get("Idempotency-Key")).toMatch(/^product-password-change-/)
    expect(JSON.parse(String(change?.init?.body))).toEqual({ current_password: "Initial@2026", new_password: "Changed@2026" })
    await screen.findByText("当前没有可用的管理功能")
    const catalog = requests.find(({ url }) => url.endsWith("/api/console/modules"))
    expect(new Headers(catalog?.init?.headers).get("Authorization")).toBe("Bearer token-1")
    expect(catalog?.init?.credentials).toBe("omit")
  })

  it("keeps the forced-password gate local until valid input and offers a real logout escape", async () => {
    const requests: string[] = []
    fetchRequest.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input)
      requests.push(url)
      if (url.endsWith("/api/auth/refresh")) return new Response("{}", { status: 401 })
      if (url.endsWith("/api/auth/login")) return Response.json({ ...loginSession, must_change_password: true })
      if (url.endsWith("/api/auth/logout")) return new Response(null, { status: 204 })
      return new Response("{}", { status: 404 })
    })
    const user = userEvent.setup()
    render(<App />)

    await screen.findByRole("heading", { name: "登录 Praxis" })
    await user.type(screen.getByLabelText("登录账号"), "admin@example.com")
    await user.type(screen.getByLabelText("密码"), "Initial@2026")
    await user.click(screen.getByRole("button", { name: "登录" }))

    const nextPassword = await screen.findByLabelText("新密码", { exact: true })
    await user.type(screen.getByLabelText("当前初始化密码"), "Initial@2026")
    await user.type(nextPassword, "short")
    await user.type(screen.getByLabelText("确认新密码"), "different")
    await user.click(screen.getByRole("button", { name: "更新密码并继续" }))

    expect(await screen.findByRole("alert")).toHaveTextContent("两次输入的新密码不一致")
    expect(requests.some((url) => url.endsWith("/api/auth/change-password"))).toBe(false)
    await user.click(screen.getByRole("button", { name: "显示 新密码" }))
    expect(nextPassword).toHaveAttribute("type", "text")
    await user.click(screen.getByRole("button", { name: "退出登录" }))
    expect(await screen.findByRole("heading", { name: "登录 Praxis" })).toBeInTheDocument()
    expect(requests.some((url) => url.endsWith("/api/auth/logout"))).toBe(true)
  })

  it("shows a recoverable module catalog failure and retries from the rendered control", async () => {
    let catalogAttempts = 0
    fetchRequest.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith("/api/auth/refresh")) return Response.json(loginSession)
      if (url.endsWith("/api/console/modules")) {
        catalogAttempts += 1
        if (catalogAttempts === 1) return Response.json({
          code: "runtime.unavailable",
          message: "Runtime 暂不可用",
          request_id: "request-runtime-1",
        }, { status: 503 })
        return emptyModuleCatalog()
      }
      return new Response("{}", { status: 404 })
    })
    const user = userEvent.setup()
    render(<App />)

    const failure = await screen.findByRole("alert")
    expect(failure).toHaveTextContent("无法获取功能列表")
    expect(failure).toHaveTextContent("console.module_catalog_unavailable · HTTP 503")
    expect(screen.queryByText("当前没有可用的管理功能")).not.toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "重试" }))
    expect(await screen.findByText("当前没有可用的管理功能")).toBeInTheDocument()
    expect(catalogAttempts).toBe(2)
  })

  it("switches the full shell locale without exposing implementation details", async () => {
    fetchRequest.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith("/api/auth/refresh")) return Response.json(loginSession)
      if (url.endsWith("/api/console/modules")) return emptyModuleCatalog()
      return new Response("{}", { status: 404 })
    })
    const user = userEvent.setup()
    render(<App />)

    expect(await screen.findByRole("heading", { name: "当前没有可用的管理功能" })).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "个人中心" }))
    await user.click(screen.getByRole("menuitemradio", { name: "English" }))

    expect(await screen.findByRole("heading", { name: "No management areas are available" })).toBeInTheDocument()
    expect(document.documentElement.lang).toBe("en-US")
    expect(window.localStorage.getItem("praxis.console.locale")).toBe("en-US")
    expect(screen.queryByText(/Source Owner|BFF|31800|tenant-1/)).not.toBeInTheDocument()
  })
})
