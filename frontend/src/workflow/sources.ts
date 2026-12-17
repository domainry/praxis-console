import { delivery, active, type Person } from "../pages/projectDelivery";

import { projectAdmin } from "../pages/projectRoutes";
import type { IdentitySession } from "../auth-client";
import type { ConsoleSourceModule } from "../modules/contracts";
import { sourceModuleRequest } from "../modules/transport";
import type { Item, Target } from "./model";

export type Decision = {
  taskID?: string;
  action: string;
  comment: string;
  tools: string[];
  confirmed: boolean;
};
export type Card = Item & {
  perform?: (d: Decision) => Promise<unknown>;
  extra?: string[];
  tools?: string[];
  confirm?: string;
  details?: string[];
};
type Role = {
  key: string;
  label: string;
  status: string;
  definition?: { audience?: string };
};
export function sources(
  session: IdentitySession,
  modules: ConsoleSourceModule[],
  signal: AbortSignal,
) {
  const api = delivery(session, modules, signal);
  const caps = new Set(session.permissions?.map((x) => x.split(";")[0]));
  async function request(owner: string, path: string) {
    const module = modules.find((m) => m.owner_service === owner);
    if (!module) throw Error("服务尚未启用");
    const response = await sourceModuleRequest(
      session,
      module,
      {
        audience: owner,
        path,
        init: { method: "GET", headers: { Accept: "application/json" } },
      },
      signal,
    );
    if (!response.ok)
      throw Error(
        response.status === 403
          ? "缺少业务操作权限"
          : response.status === 409
            ? "申请已更新或需要跨周期确认，请刷新核对"
            : "处理失败，请核对配置和审批内容",
      );
    return response.json();
  }
  async function directory() {
    const people = await api.people();
    return people
      .filter((p) => p.status === "active")
      .map((p: Person) => ({
        ID: p.user_id,
        Name:
          (p.name || p.email || p.user_id) +
          (p.name && p.email ? " · " + p.email : ""),
      }));
  }
  async function roles() {
    const roles: Target[] = [];
    let cursor = "";
    do {
      const r = await request(
        "praxis-identity",
        "/api/identity-management/v1/roles?limit=100" +
          (cursor ? "&after=" + encodeURIComponent(cursor) : ""),
      );
      for (const role of r.items as Role[])
        if (
          role.status === "active" &&
          (!role.definition?.audience || role.definition.audience === "user")
        )
          roles.push({ ID: role.key, Name: role.label || role.key });
      if (!r.has_next || !r.next_id || r.next_id === cursor) break;
      cursor = r.next_id;
    } while (!signal.aborted);
    return roles;
  }
  async function cards(items: Item[], admin: boolean): Promise<Card[]> {
    const result: Card[] = items.map((c) => {
      const b = c.Business;
      return {
        ...c,
        details: b?.Details?.filter(Boolean),
        tools: b?.RequiresTools ? (c.Tools ?? b.Tools ?? []) : undefined,
        confirm:
          b?.Period && b.Period !== new Date().toISOString().slice(0, 7)
            ? "确认跨周期追加额度"
            : undefined,
        extra:
          admin && ["failed", "queued"].includes(c.Execution ?? "")
            ? ["retry"]
            : [],
      };
    });
    // Resource maintenance is separate from decisions. Only owner-authorized
    // administrators can verify provisioning or revoke a grant.
    if (
      projectAdmin(caps) &&
      result.some(
        (c) =>
          c.Business?.Source.startsWith("control.") &&
          c.Execution === "succeeded" &&
          c.State === "approved",
      )
    ) {
      const plan = await api.plan().catch(() => null);
      if (plan?.Admin)
        for (const c of result) {
          if (
            !c.Business?.Source.startsWith("control.") ||
            c.Execution !== "succeeded" ||
            c.State !== "approved"
          )
            continue;
          const r = plan.Requests.find((t) => t.ID === c.Business?.ID);
          if (
            !r ||
            r.State !== "approved" ||
            !active(r.Until) ||
            (r.CPU && !caps.has("code.environments.manage"))
          )
            continue;
          c.extra = ["revoke"];
          c.perform = async (d) => {
            if (!c.extra?.includes(d.action)) throw Error("无效操作");
            await api.change(plan, {
              action: d.action,
              source: r.ID,
              reason: d.comment,
            });
          };
        }
    }
    return result;
  }
  return { directory, roles, cards };
}
