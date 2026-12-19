import { Button } from "./components/ui/button";
import { approveApplicationLogin } from "./modules/transport";
import { useEffect, useRef, useState } from "react";
import type { IdentitySession } from "./auth-client";

const key = "praxis.oauth.pending";
const ssoAuthorizeKey = "praxis.sso.authorize";

// Preserve only the strict PKCE SSO authorize parameters across Console login
// so first-party microservices (e.g. Praxis Knowledge) can complete SSO without
// hosting their own login page. Console never redirects directly to redirect_uri;
// it only forwards to same-origin /api/auth/authorize where Praxis Identity
// validates client_id, exact allowlisted redirect_uri, and PKCE S256.
export function ssoAuthorizeRequest() {
  const params = new URLSearchParams(location.search);
  if (location.pathname === "/" && params.get("sso_authorize") === "1") {
    const clientID = params.get("client_id")?.trim() || "";
    const redirectURI = params.get("redirect_uri")?.trim() || "";
    const state = params.get("state")?.trim() || "";
    const codeChallenge = params.get("code_challenge")?.trim() || "";
    const codeChallengeMethod = params.get("code_challenge_method")?.trim() || "";
    if (
      clientID &&
      redirectURI &&
      state &&
      codeChallenge &&
      codeChallengeMethod === "S256"
    ) {
      const sanitized = new URLSearchParams({
        client_id: clientID,
        redirect_uri: redirectURI,
        state,
        code_challenge: codeChallenge,
        code_challenge_method: codeChallengeMethod,
      });
      const serialized = sanitized.toString();
      sessionStorage.setItem(ssoAuthorizeKey, serialized);
      return serialized;
    }
  }
  if (location.pathname === "/auth/callback") {
    return sessionStorage.getItem(ssoAuthorizeKey);
  }
  sessionStorage.removeItem(ssoAuthorizeKey);
  return null;
}

export function MicroserviceSSOAuthorize({ query }: { query: string }) {
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    sessionStorage.removeItem(ssoAuthorizeKey);
    location.replace(`/api/auth/authorize?${query}`);
  }, [query]);
  return (
    <main className="loading-screen" role="status">
      正在通过企业统一身份完成单点登录…
    </main>
  );
}

// Preserve only the opaque request across an external identity provider callback.
export function applicationRequest() {
  const request = new URLSearchParams(location.search).get("praxis_oauth");
  if (
    location.pathname === "/" &&
    request &&
    /^[a-zA-Z0-9_-]{43}$/.test(request)
  ) {
    sessionStorage.setItem(key, request);
    return request;
  }
  if (location.pathname === "/auth/callback")
    return sessionStorage.getItem(key);
  sessionStorage.removeItem(key);
  return null;
}

export function ApplicationLogin({
  request,
  session,
}: {
  request: string;
  session: IdentitySession;
}) {
  const started = useRef(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [app, setApp] = useState<{
    name: string;
    client_id: string;
    redirect_uri: string;
    scope: string;
  }>();
  async function authorize(decision?: "allow" | "deny") {
    setBusy(true);
    try {
      const response = await approveApplicationLogin(
        session,
        request,
        decision,
      );
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (result.redirect) {
        location.replace(result.redirect);
        return;
      }
      if (!result.name || !result.redirect_uri) throw new Error();
      setApp(result);
      setBusy(false);
    } catch {
      setFailed(true);
    }
  }
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    sessionStorage.removeItem(key);
    void authorize();
  }, [request, session]);
  if (failed)
    return (
      <main className="loading-screen" role="alert">
        <div>
          授权已过期或当前账号无权访问，请从应用重新登录。{" "}
          <a href="/">返回企业控制台</a>
        </div>
      </main>
    );
  if (!app)
    return (
      <main className="loading-screen" role="status">
        正在核对应用信息…
      </main>
    );
  return (
    <main className="oauth-login">
      <section className="oauth-consent" aria-labelledby="consent-heading">
        <strong>Praxis · 应用授权</strong>
        <h1 id="consent-heading">允许「{app.name}」使用你的企业账号登录？</h1>
        <p>当前账号　{session.user.email || session.user.name}</p>
        <p>
          该应用将获得你的用户标识、姓名
          {app.scope === "profile email" ? "和邮箱" : ""}。
        </p>
        <div>
          登录后将返回 <bdi>{new URL(app.redirect_uri).origin}</bdi>
        </div>
        <small>Client ID　{app.client_id}</small>
        <footer>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => void authorize("deny")}
          >
            拒绝
          </Button>
          <Button disabled={busy} onClick={() => void authorize("allow")}>
            允许并登录
          </Button>
        </footer>
      </section>
    </main>
  );
}
