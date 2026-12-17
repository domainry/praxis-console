const prefix = "praxis-gh-";
const validState = /^praxis-gh-[A-Za-z0-9_-]{43}$/;
function encode(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

// Handle only a popup initiated by the repository dialog, before starting the
// normal console session. The verifier stays in the initiating tab.
export function githubCallback() {
  const params = new URLSearchParams(location.search);
  const state = params.get("state") ?? "";
  if (!validState.test(state)) return false;
  history.replaceState(null, "", "/");
  const channel = new BroadcastChannel(state);
  channel.postMessage({ state, code: params.has("error") ? null : params.get("code") });
  channel.close();
  window.close();
  return true;
}

export async function authorizeGitHub(clientId: string, signal: AbortSignal, review = false) {
  if (signal.aborted || !/^[A-Za-z0-9_-]{4,80}$/.test(clientId)) throw new Error("github.invalid");
  const state = prefix + encode(crypto.getRandomValues(new Uint8Array(32)));
  const verifier = encode(crypto.getRandomValues(new Uint8Array(32)));
  const channel = new BroadcastChannel(state);
  const popup = window.open("about:blank", "_blank", "popup,width=680,height=760");
  if (!popup) {
    channel.close();
    throw new Error("github.popup");
  }
  let cleanup: () => void = () => {};
  try {
    popup.opener = null;
    const challenge = encode(
      new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))),
    );
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: location.origin + "/",
      ...(review ? {} : {scope:"repo"}),
      state,
      code_challenge: challenge,
      code_challenge_method: "S256",
    });
    if (signal.aborted) throw new Error("github.cancelled");
    return await new Promise<{ code: string; verifier: string }>((resolve, reject) => {
      function cancel() {
        reject(new Error("github.cancelled"));
      }
      const timer = window.setTimeout(cancel, 300000);
      const closed = window.setInterval(() => {
        if (popup.closed) cancel();
      }, 1000);
      signal.addEventListener("abort", cancel, { once: true });
      cleanup = () => {
        clearTimeout(timer);
        clearInterval(closed);
        signal.removeEventListener("abort", cancel);
      };
      channel.onmessage = ({ data }) => {
        if (data?.state !== state) return;
        if (typeof data.code !== "string" || !/^[a-zA-Z0-9_-]{8,128}$/.test(data.code)) return cancel();
        resolve({ code: data.code, verifier });
      };
      popup.location.replace("https://github.com/login/oauth/authorize?" + params);
    });
  } finally {
    cleanup();
    channel.close();
    popup.close();
  }
}
