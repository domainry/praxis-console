import { afterEach, expect, it, vi } from "vitest";
import { authorizeGitHub, githubCallback } from "./github";
import { connectionProvisioner } from "../project-client";

afterEach(() => {
  vi.restoreAllMocks();
  history.replaceState(null, "", "/");
});

for (const mode of ["cancel","review","discovery"])
  it("validates GitHub popup state and permissions for " + mode, async () => {
    const cancel = mode === "cancel";
    const close = vi.fn();
    vi.spyOn(window, "close").mockImplementation(() => {});
    let auth: URL | undefined;
    vi.spyOn(window, "open").mockReturnValue({
      close,
      closed: false,
      location: {
        replace: (u: string) => {
          auth = new URL(u);
        },
      },
    } as unknown as Window);
    const pending = authorizeGitHub("test-client", new AbortController().signal, mode === "review");
    await vi.waitFor(() => expect(auth).toBeTruthy());
    const state = auth!.searchParams.get("state")!;
    expect(auth!.searchParams.get("scope")).toBe(mode === "review" ? null : "repo");
    expect(auth!.origin).toBe("https://github.com");
    expect(auth!.searchParams.get("code_challenge_method")).toBe("S256");
    history.replaceState(null, "", "/?state=ignored&code=invalid");
    expect(githubCallback()).toBe(false);
    history.replaceState(null, "", "/?state=" + state + (cancel ? "&error=access_denied" : "&code=test-code"));
    expect(githubCallback()).toBe(true);
    expect(location.search).toBe("");
    if (cancel) await expect(pending).rejects.toThrow("cancelled");
    else {
      const githubOAuth = await pending;
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(githubOAuth.verifier));
      expect(Buffer.from(digest).toString("base64url")).toBe(auth!.searchParams.get("code_challenge"));
      if (mode === "review") {
        expect(githubOAuth.code).toBe("test-code");
        expect(close).toHaveBeenCalled();
        return;
      }
      const bodies: string[] = [];
      const provision = connectionProvisioner(
        "praxis-control",
        "/code/repositories",
        new Set(["secret.tenant.manage", "code.repository_connections.manage"]),
        async (input) => {
          bodies.push(String(input.init?.body));
          return Response.json({ secret_id: "example", grant_id: "grant" });
        },
      )!;
      await provision({
        githubOAuth,
        secretValue: "",
        name: "example",
        connectionKey: "example",
        purpose: "git_discovery",
        kind: "bearer_token",
      });
      expect(JSON.parse(bodies[0])).toEqual({
        name: "example",
        kind: "bearer_token",
        github_code: "test-code",
        github_verifier: githubOAuth.verifier,
      });
      expect(bodies[1]).not.toContain("test-code");
    }
    expect(close).toHaveBeenCalled();
  });
