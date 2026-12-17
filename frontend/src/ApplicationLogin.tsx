import { Button } from "./components/ui/button";
import { approveApplicationLogin } from "./modules/transport";
import { useEffect, useRef, useState } from "react";
import type { IdentitySession } from "./auth-client";

const key = "praxis.oauth.pending";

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
