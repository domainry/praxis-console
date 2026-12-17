import { authClient, type IdentitySession } from "../auth-client";

const marker = "praxis.identity.test";
const topic = "praxis-test-";
export function ssoTestCallback() {
  if (location.pathname !== "/auth/callback") return false;
  const raw = sessionStorage.getItem(marker);
  if (!raw) return false;
  sessionStorage.removeItem(marker);
  const params = new URLSearchParams(location.search);
  history.replaceState(null, "", location.pathname);
  document.body.textContent = "请返回控制台查看登录诊断结果 / Return to the console for results.";
  try {
    const pending = JSON.parse(raw);
    const channel = new BroadcastChannel(topic + pending.nonce);
    const code = params.get("code");
    const valid =
      Date.now() < pending.until &&
      params.getAll("state").length === 1 &&
      params.get("state") === pending.state &&
      params.getAll("code").length === 1 &&
      code &&
      code.length <= 2048 &&
      !params.has("error");
    channel.postMessage(valid ? { state: pending.state, code } : { error: "callback" });
    channel.close();
  } finally {
    window.close();
  }
  return true;
}

async function exchange(session: IdentitySession, code: string, returnURL: string, signal: AbortSignal) {
  const origin = (import.meta.env.VITE_PRAXIS_API_ORIGIN ?? "").replace(/\/$/, "");
  const res = await fetch(origin + "/api/auth/code/exchange", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "X-Praxis-Login-Test": "1",
      Authorization: "Bearer " + session.access_token,
      "X-Domainry-Product-Surface": "business_workspace",
    },
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    signal,
    body: JSON.stringify({ code, return_url: returnURL }),
  });
  const data = await res.json();
  if (!res.ok)
    throw Error(
      res.status === 403
        ? "denied"
        : res.status === 502
          ? "cleanup"
          : JSON.stringify(data).includes("sso.mapping_failed")
            ? "mapping"
            : "exchange",
    );
  if (
    typeof data?.user_id !== "string" ||
    !data.user_id ||
    typeof data.email !== "string" ||
    typeof data.role !== "string"
  )
    throw Error("mapping");
  return { userId: data.user_id, email: data.email, role: data.role };
}

export async function testSSO(session: IdentitySession, provider: string, domain: string, signal: AbortSignal) {
  signal.throwIfAborted();
  if (!/^[a-z][a-z0-9_-]{1,63}$/.test(provider) || !domain.trim()) throw Error("domain");
  const nonce = crypto.randomUUID();
  const channel = new BroadcastChannel(topic + nonce);
  const popup = window.open("about:blank", "_blank", "popup,width=650,height=800");
  if (!popup) {
    channel.close();
    throw Error("popup");
  }
  const until = Date.now() + 300000;
  const lifetime = AbortSignal.any([signal, AbortSignal.timeout(300000)]);
  const returnURL = location.origin + "/auth/callback";
  const close = () => popup.close();
  lifetime.addEventListener("abort", close, { once: true });
  try {
    popup.opener = null;
    const providers = await authClient.discoverEnterpriseProviders(domain).catch(() => {
      throw Error("domain");
    });
    lifetime.throwIfAborted();
    if (!providers.some((p) => p.key === provider && p.enabled)) throw Error("domain");
    const challenge = await authClient.startProvider(provider, returnURL, domain).catch(() => {
      throw Error("start");
    });
    lifetime.throwIfAborted();
    if (!challenge.auth_url) throw Error("start");
    const target = new URL(challenge.auth_url);
    if (target.protocol !== "https:" || target.username || target.password) throw Error("start");
    popup.sessionStorage.removeItem("praxis.identity.provider_login");
    popup.sessionStorage.setItem(marker, JSON.stringify({ nonce, state: challenge.state, until }));
    // The callback posts its result immediately before closing. Allow a queued
    // BroadcastChannel message to arrive before treating closure as cancellation.
    let observedClosed = false;
    const closed = new AbortController();
    const waiting = AbortSignal.any([lifetime, closed.signal]);
    const poll = window.setInterval(() => {
      if (popup.closed && observedClosed) closed.abort();
      observedClosed = popup.closed;
    }, 500);
    const code = await new Promise<string>((resolve, reject) => {
      channel.onmessage = ({ data }) => {
        if (
          data?.state !== challenge.state ||
          typeof data.code !== "string" ||
          !data.code ||
          data.code.length > 2048
        )
          reject(Error("callback"));
        else resolve(data.code);
      };
      waiting.addEventListener("abort", () => reject(Error(closed.signal.aborted ? "cancelled" : "timeout")), { once: true });
      popup.location.replace(target.href);
    }).finally(() => {
      window.clearInterval(poll);
      channel.onmessage = null;
    });
    return await exchange(session, code, returnURL, lifetime);
  } finally {
    lifetime.removeEventListener("abort", close);
    channel.close();
    close();
  }
}
