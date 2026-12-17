import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { expect, it, vi } from "vitest";
import { authorizeGitHub, githubCallback } from "./github";

const binary = process.env.PRAXIS_SECRET_TEST_BIN;
it.skipIf(!binary)("exchanges popup codes with Secret and reauthorizes after revocation", async () => {
  const codes = new Map<string, string>();
  const active = new Set<string>();
  const states = new Set<string>();
  let replays = 0;
  let revoked = 0;
  const issuer = createServer(async (req, res) => {
    if (req.url === "/login/oauth/access_token") {
      let body = "";
      for await (const chunk of req) body += chunk;
      const form = new URLSearchParams(body);
      const code = form.get("code") ?? "";
      const challenge = createHash("sha256").update(form.get("code_verifier") ?? "").digest("base64url");
      res.setHeader("Content-Type", "application/json");
      if (!codes.has(code)) {
        replays++;
        return res.end(JSON.stringify({ error: "bad_verification_code" }));
      }
      if (form.get("client_id") !== "test-client" || form.get("client_secret") !== "local-test-only" ||
          form.get("redirect_uri") !== location.origin + "/" || codes.get(code) !== challenge) {
        return res.writeHead(400).end();
      }
      codes.delete(code);
      const token = randomBytes(24).toString("hex");
      active.add(token);
      return res.end(JSON.stringify({ access_token: token, scope: "repo", token_type: "bearer" }));
    }
    const token = req.headers.authorization?.replace(/^Bearer /, "") ?? "";
    if (!active.has(token)) return res.writeHead(401).end();
    if (req.url === "/revoke") {
      active.delete(token);
      revoked++;
      return res.writeHead(204).end();
    }
    res.writeHead(req.url === "/user/repos" ? 200 : 404).end();
  });
  issuer.listen(0, "127.0.0.1");
  await once(issuer, "listening");
  try {
    const addr = issuer.address();
    if (!addr || typeof addr === "string") throw new Error("no test port");
    const endpoint = "http://127.0.0.1:" + addr.port;
    vi.spyOn(window, "close").mockImplementation(() => {});
    for (const cancel of [true, false, false]) {
      let auth: URL | undefined;
      vi.spyOn(window, "open").mockReturnValue({
        closed: false, close: vi.fn(), location: { replace: (u: string) => { auth = new URL(u); } },
      } as unknown as Window);
      const pending = authorizeGitHub("test-client", new AbortController().signal);
      await vi.waitFor(() => expect(auth).toBeTruthy());
      expect(auth!.origin + auth!.pathname).toBe("https://github.com/login/oauth/authorize");
      const params = auth!.searchParams;
      expect(params.get("client_id")).toBe("test-client");
      expect(params.get("redirect_uri")).toBe(location.origin + "/");
      expect(params.get("scope")).toBe("repo");
      expect(params.get("code_challenge_method")).toBe("S256");
      const state = params.get("state")!;
      expect(states.has(state)).toBe(false);
      states.add(state);
      const code = randomBytes(16).toString("hex");
      if (!cancel) codes.set(code, params.get("code_challenge")!);
      history.replaceState(null, "", "/?state=" + state + (cancel ? "&error=access_denied" : "&code=" + code));
      expect(githubCallback()).toBe(true);
      if (cancel) {
        await expect(pending).rejects.toThrow("cancelled");
        continue;
      }
      const result = await pending;
      await new Promise<void>((resolve, reject) => {
        const child = execFile(binary!, ["-test.run=^TestLocalOAuthExchange$", "-test.v"], {
          env: { ...process.env, PRAXIS_LOCAL_OAUTH_TEST: endpoint }, timeout: 10000,
        }, (err, stdout) => {
          if (err || !stdout.includes("--- PASS: TestLocalOAuthExchange")) reject(new Error(stdout || "exchange failed"));
          else resolve();
        });
        child.stdin!.end(JSON.stringify({ Origin: location.origin, ...result }));
      });
      expect(active.size).toBe(0);
    }
    expect([codes.size, replays, revoked]).toEqual([0, 2, 2]);
  } finally {
    issuer.close();
    vi.restoreAllMocks();
    history.replaceState(null, "", "/");
  }
}, 30000);
