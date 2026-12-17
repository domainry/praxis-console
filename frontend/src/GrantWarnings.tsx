import { useEffect, useState } from "react";
import type { IdentitySession } from "./auth-client";
import type { useSourceModules } from "./modules/useSourceModules";
import { sourceModuleRequest } from "./modules/transport";
const scopes = [
  ["mine", "own", "user"],
  ["tenant", "tenant", "tenant"],
] as const;
type Routes = ReturnType<typeof useSourceModules>["routes"];
export function GrantWarnings({
  session,
  routes,
  locale,
}: {
  session: IdentitySession;
  routes: Routes;
  locale: string;
}) {
  const [counts, setCounts] = useState<Record<string, number>>({});
  useEffect(() => {
    const ctrl = new AbortController();
    const permissions = new Set(session.permissions?.map((p) => p.split(";")[0]));
    let busy = false;
    const poll = async () => {
      if (busy || ctrl.signal.aborted || document.hidden) return;
      busy = true;
      const values: Record<string, number> = {};
      for (const [page, scope, resource] of scopes) {
        const route = routes.get("/secrets/" + page);
        if (
          !route ||
          route.module.owner_service !== "praxis-secret" ||
          !permissions.has("secret." + scope + ".manage")
        )
          continue;
        try {
          const response = await sourceModuleRequest(
            session,
            route.module,
            { audience: "praxis-secret", path: "/api/secret-management/v1/" + resource + "-secrets?limit=1" },
            ctrl.signal,
          );
          const raw = response.headers.get("Praxis-Grant-Warnings");
          if (!response.ok || raw === null || !/^\d+$/.test(raw)) throw Error();
          values[page] = Number(raw);
        } catch {
          values[page] = -1;
        }
      }
      if (!ctrl.signal.aborted) setCounts(values);
      busy = false;
    };
    void poll();
    const timer = setInterval(poll, 5 * 60 * 1000);
    document.addEventListener("visibilitychange", poll);
    return () => {
      ctrl.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [session, routes]);
  const zh = locale === "zh-CN";
  if (!Object.values(counts).some((n) => n !== 0)) return null;
  return (
    <div role="status" style={{ padding: "8px 20px", color: "#824209", background: "#fff5dc" }}>
      {scopes.map(([page]) => {
        const n = counts[page];
        if (!n) return null;
        const title =
          page === "mine" ? (zh ? "个人密钥" : "Personal secrets") : zh ? "组织密钥" : "Organization secrets";
        return (
          <a style={{ marginRight: 16, textDecoration: "underline" }} key={page} href={"#secrets/" + page}>
            {title} ·{" "}
            {n < 0
              ? zh
                ? "预警检查失败"
                : "Check failed"
              : n + (zh ? " 项授权将在 6 小时内到期或续期失败" : " grants expiring within 6h or renewal failed")}
          </a>
        );
      })}
    </div>
  );
}
