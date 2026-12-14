import { afterEach, describe, expect, it, vi } from "vitest"

import { authClient, IdentityError, type IdentitySession } from "./auth-client"

const session: IdentitySession = {
  session_id: "session-1",
  tenant_id: "tenant-1",
  access_token: "access-token",
  default_role: "console_administrator",
  user: { id: "user-1", user_id: "user-1" },
}

afterEach(() => vi.restoreAllMocks())

describe("Action Assurance browser boundary", () => {
  it("accepts the action assurance purpose and sends no identity selectors", async () => {
    const request = vi.fn(async (_path: string, _body: Record<string, string>) => json({
      provider: "totp",
      state: "challenge-state-1234567890",
      type: "otp",
      purpose: "action_assurance",
      status: "active",
      masked_destination: "Authenticator app",
      expires_at: future(10 * 60_000),
    }))
    const challenge = await authClient.beginActionAssurance(request)
    expect(challenge.purpose).toBe("action_assurance")
    expect(request).toHaveBeenCalledWith("challenges", {})
  })

  it("rejects a development challenge that leaks the OTP or redirects to arbitrary authentication UI", async () => {
    const request = vi.fn(async () => json({
      provider: "totp", state: "challenge-state-1234567890", purpose: "action_assurance", status: "active",
      code: "123456", expires_at: future(10 * 60_000),
    }))
    await expect(authClient.beginActionAssurance(request)).rejects.toMatchObject({ status: 502, code: "identity.action_assurance_response_invalid" })

    request.mockImplementationOnce(async () => json({
      provider: "totp", state: "challenge-state-1234567890", purpose: "action_assurance", status: "active",
      auth_url: "https://attacker.example/verify", expires_at: future(10 * 60_000),
    }))
    await expect(authClient.beginActionAssurance(request)).rejects.toBeInstanceOf(IdentityError)
  })

  it("binds the receipt to the current tenant and user and rejects additive secret fields", async () => {
    const challenge = { provider: "totp", state: "challenge-state-1234567890", purpose: "action_assurance", status: "active", expires_at: future(10 * 60_000) }
    const request = vi.fn(async () => json({
      token: "r".repeat(64), tenant_id: "tenant-1", subject_id: "user-1", methods: ["otp"], expires_at: future(2 * 60_000),
    }))
    await expect(authClient.verifyActionAssurance(request, session, challenge, "123456")).resolves.toMatchObject({ token: "r".repeat(64) })

    request.mockImplementationOnce(async () => json({
      token: "r".repeat(64), tenant_id: "tenant-2", subject_id: "user-1", methods: ["otp"], expires_at: future(2 * 60_000),
    }))
    await expect(authClient.verifyActionAssurance(request, session, challenge, "123456")).rejects.toMatchObject({ status: 502 })

    request.mockImplementationOnce(async () => json({
      token: "r".repeat(64), tenant_id: "tenant-1", subject_id: "user-1", methods: ["otp"], expires_at: future(2 * 60_000), private_key: "leak",
    }))
    await expect(authClient.verifyActionAssurance(request, session, challenge, "123456")).rejects.toMatchObject({ status: 502 })
  })
})

function future(offset: number): string { return new Date(Date.now() + offset).toISOString() }
function json(value: unknown): Response { return Response.json(value, { headers: { "Content-Type": "application/json" } }) }
