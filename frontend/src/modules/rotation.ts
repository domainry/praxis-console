import type { IdentitySession } from "../auth-client";
import type { AuthorizedModuleRoute } from "./useSourceModules";
import { sourceModuleRequest } from "./transport";

export function rotationVerifier(
  session: IdentitySession,
  routes: Map<string, AuthorizedModuleRoute>,
  caps: ReadonlySet<string>,
  lifetime: AbortSignal,
) {
  return async (kind: "git" | "model", connection: string, secret: string, grant: string, abort: AbortSignal) => {
    const git = kind === "git";
    const api = git ? "praxis-control" : "praxis-llm-gateway";
    const route = routes.get(git ? "/code/repositories" : "/models/connections");
    if (
      route?.module.owner_service !== api ||
      !caps.has(git ? "code.repository_connections.manage" : "model.connection.manage")
    )
      throw Error("permission");
    if (
      ![connection, secret, grant].every(
        (v) => typeof v === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,190}$/.test(v),
      )
    )
      throw Error("invalid");
    const signal = AbortSignal.any([abort, lifetime, AbortSignal.timeout(45000)]);
    async function send(path: string, body?: object) {
      const res = await sourceModuleRequest(
        session,
        route!.module,
        {
          audience: api,
          path,
          init: body
            ? {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  Accept: "application/json",
                  "Idempotency-Key": crypto.randomUUID(),
                },
                body: JSON.stringify(body),
              }
            : { method: "GET" },
        },
        signal,
      );
      if (!res.ok) throw Error(res.status === 403 ? "permission" : res.status === 409 ? "changed" : "upstream");
      return res.json();
    }
    if (git) {
      const base = "/api/control-management/v1";
      const impact = await send(base + "/git-connections/impact?connection_id=" + encodeURIComponent(connection));
      if (!impact.active || typeof impact.revision !== "string" || !impact.revision) throw Error("changed");
      const data = await send(base + "/git-repositories/sync", {
        connection_id: connection,
        revision: impact.revision,
        expected_secret: secret,
        expected_grant: grant,
        page: 1,
      });
      if (!Array.isArray(data.items) || typeof data.more !== "boolean") throw Error("upstream");
      return;
    }
    const base = "/api/model-management/v1/connections";
    const seen = new Set<string>();
    let cursor = "";
    do {
      const list = await send(base + "?limit=100" + (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""));
      if (!Array.isArray(list.items)) throw Error("upstream");
      const record = list.items.find(
        (item: Record<string, unknown>) =>
          item.connection_key === connection &&
          item.credential_secret_id === secret &&
          item.credential_grant_id === grant &&
          item.status === "active",
      );
      if (record && typeof record.connection_revision === "string") {
        const data = await send(base + "/discover", {
          connection_key: connection,
          connection_revision: record.connection_revision,
        });
        if (!Array.isArray(data.models) || !data.models.every((v: unknown) => typeof v === "string" && v))
          throw Error("upstream");
        return;
      }
      cursor = list.next_cursor ?? "";
      if (typeof cursor !== "string" || cursor.length > 1024 || seen.has(cursor)) throw Error("upstream");
      seen.add(cursor);
    } while (cursor);
    throw Error("changed");
  };
}
