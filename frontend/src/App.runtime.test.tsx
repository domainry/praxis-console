/** @vitest-environment-options {"url":"http://127.0.0.1:31800/"} */
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"

import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import App from "./App"
import { parseModuleCatalog } from "./modules/contracts"

const { fetchRuntime, nativeFetch } = vi.hoisted(() => {
  const nativeFetch = globalThis.fetch.bind(globalThis)
  const fetchRuntime = vi.fn<typeof globalThis.fetch>()
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => fetchRuntime(input, init))
  return { fetchRuntime, nativeFetch }
})

const runtimeOrigin = process.env.PRAXIS_RUNTIME_ORIGIN ?? ""
const credentialPath = process.env.PRAXIS_RUNTIME_CREDENTIAL ?? ""

beforeEach(() => {
  window.history.replaceState(null, "", "/")
  window.localStorage.setItem("praxis.console.locale", "zh-CN")
})

afterEach(() => {
  cleanup()
  window.localStorage.clear()
  fetchRuntime.mockReset()
})

describe.runIf(Boolean(runtimeOrigin && credentialPath))("real Console and Identity journey", () => {
  it("finds enterprise sign-in options and opens the fixed development administrator’s management directory", async () => {
    const origin = new URL(runtimeOrigin)
    if (origin.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(origin.hostname)) {
      throw new Error("The runtime test requires a loopback development endpoint")
    }
    const credential = JSON.parse(readFileSync(credentialPath, "utf8")) as {
      login_id: string
      initial_password: string
      must_change_password: boolean
    }
    if (credential.must_change_password !== false) throw new Error("The runtime test requires a development account without password rotation")

    const cookies = new Map<string, string>()
    const requests: Array<{ path: string; method: string; bearer: boolean; status: number }> = []
    fetchRuntime.mockImplementation(async (input, init = {}) => {
      const url = new URL(String(input), origin)
      if (url.origin !== origin.origin) throw new Error("The runtime test only sends requests to the configured local gateway")
      const headers = new Headers(init.headers)
      const useCookie = init.credentials === "include" && url.pathname.startsWith("/api/auth/")
      if (useCookie && cookies.size) headers.set("Cookie", [...cookies].map(([name, value]) => `${name}=${value}`).join("; "))
      const response = await nativeFetch(url, { ...init, headers })
      requests.push({
        path: url.pathname, method: init.method ?? "GET", bearer: headers.has("Authorization"), status: response.status,
      })
      if (useCookie) {
        for (const entry of response.headers.getSetCookie()) {
          const [pair] = entry.split(";", 1)
          const separator = pair.indexOf("=")
          if (separator <= 0) continue
          const name = pair.slice(0, separator)
          const value = pair.slice(separator + 1)
          if (name === "praxis_console_csrf") document.cookie = entry
          if (value) cookies.set(name, value)
          else cookies.delete(name)
        }
      }
      if (url.pathname === "/api/console/modules" && response.ok) {
        const catalog = parseModuleCatalog(await response.clone().json())
        const identity = catalog.modules.find((module) => module.module_key === "praxis-identity")
        if (!identity) throw new Error("The signed catalog does not contain the Identity module")
        const artifact = await nativeFetch(new URL(identity.frontend_entry, origin))
        if (!artifact.ok || createHash("sha256").update(Buffer.from(await artifact.arrayBuffer())).digest("hex") !== identity.content_digest_sha256) {
          throw new Error("The local gateway did not serve the signed Identity artifact")
        }
      }
      return response
    })

    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole("button", { name: "企业登录" }))
    await user.type(screen.getByRole("textbox", { name: "企业域名" }), "no-login-source.example.com")
    await user.click(screen.getByRole("button", { name: "查找登录方式" }))
    expect(await screen.findByText(/该域名暂无可用/)).toBeInTheDocument()
    expect(requests).toContainEqual({ path: "/api/auth/providers/discover", method: "POST", bearer: false, status: 200 })
    await user.click(screen.getByRole("button", { name: "使用密码登录" }))
    await user.type(screen.getByLabelText("登录账号"), credential.login_id)
    await user.type(screen.getByLabelText("密码"), credential.initial_password)
    await user.click(screen.getByRole("button", { name: "登录" }))

    expect(await screen.findByRole("button", {name:"企业管理"},{timeout:5000})).toBeInTheDocument()
    expect(screen.queryByRole("link",{name:"企业概览"})).not.toBeInTheDocument()
    expect(requests).toContainEqual({ path: "/api/console/modules", method: "GET", bearer: true, status: 200 })

    for (const name of ["平台运维"]) {
      expect(screen.getByRole("heading", { name })).toBeInTheDocument()
    }
    for (const name of ["我的工作", "企业管理", "研发管理", "模型管理", "AI 安全", "运行监控", "故障排查", "运维管理"]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument()
    }
    expect(screen.queryByRole("button", { name: "密钥与服务账号" })).not.toBeInTheDocument()
    const identity = screen.getByRole("button", { name: "企业管理" })
    const overview = screen.getByRole("button", { name: "运行监控" })
    if(identity.getAttribute("aria-expanded")!=="true") await user.click(identity)
    expect(identity).toHaveAttribute("aria-expanded", "true")
    expect(overview).toHaveAttribute("aria-expanded", "false")
    await user.click(overview)
    expect(overview).toHaveAttribute("aria-expanded", "true")
    expect(identity).toHaveAttribute("aria-expanded", "false")
    await user.click(overview)
    expect(overview).toHaveAttribute("aria-expanded", "false")

    expect(screen.queryByRole("button", { name: "打开 可信设备" })).not.toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "搜索管理功能" }))
    await user.type(screen.getByRole("textbox", { name: "搜索管理功能" }), "可信设备")
    expect(screen.getByRole("button", { name: /^可信设备/ })).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "关闭搜索" }))

    cleanup()
    render(<App />)
    expect(await screen.findByRole("button", { name: "企业管理" }, { timeout: 5000 })).toBeInTheDocument()
    expect(requests).toContainEqual({ path: "/api/auth/refresh", method: "POST", bearer: false, status: 200 })

    await user.click(screen.getByRole("button", { name: "个人中心" }))
    expect(screen.getByRole("menuitem", { name: "账号安全" })).toBeInTheDocument()
    expect(screen.getByRole("menuitem", { name: "可信设备" })).toBeInTheDocument()
    await user.click(screen.getByRole("menuitem", { name: "退出登录" }))
    await screen.findByRole("heading", { name: "登录 Praxis" })
    await waitFor(() => expect(requests.some(({ path, status }) => path === "/api/auth/logout" && status === 204)).toBe(true))
  })
})
