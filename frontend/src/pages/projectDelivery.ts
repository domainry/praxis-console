import { projectAdmin } from "./projectRoutes";
import type { IdentitySession } from "../auth-client";
import type { ConsoleSourceModule } from "../modules/contracts";
import { sourceModuleRequest } from "../modules/transport";
export type Repo = { ID: string; Path: string; Access?: string };
export type Package = {
  Name: string;
  Role: string;
  Repos: Repo[];
};
export type Seat = {
  Inherited?: boolean;
  User: string;
  Package: string;
  Until: string;
};
export type Ticket = {
  Reviewer?: string;
  Cloud?: boolean;
  Environment?: CloudEnvironment;
  Profile?: string;
  VolumeBytes?: number;
  PIDLimit?: number;
  Access: string;
  Permanent?: boolean;
  Days: number;
  CPU: number;
  MemoryGiB: number;
  ID: string;
  User: string;
  Repo: string;
  Package?: string;
  Reason: string;
  State: string;
  Until: string;
  Decision: string;
};
export type PersonalDevice = {
  ID: string;
  Name: string;
  Kind: "local" | "remote";
  Source: string;
};
export type CloudEnvironment = { ID: string; Name: string };
export type Plan = {
  RequireIsolatedKernel?: boolean;
  Devices?: Record<string, PersonalDevice[] | null>;
  CloudCatalog?: {
    Profiles: {
      ExecutionProfile: string;
      CPU: number;
      MemoryBytes: number;
      VolumeBytes: number;
      PIDLimit?: number;
      DiskUsedBytes?: number;
      DiskPressureLevel?: number;
    }[];
    Environments: CloudEnvironment[];
  };
  Placements?: Record<string, { id: string }[]>;
  Machines?: Record<
    string,
    {
      Host: string;
      NodeID?: string;
      ImageReference?: string;
      UpdatedAtMS?: number;
      HomeID?: string;
      ExecutionProfile?: string;
      State: string;
      CPU: number;
      MemoryBytes: number;
      VolumeBytes: number;
      PIDLimit?: number;
      DiskUsedBytes?: number;
      DiskMeasuredAtMS?: number;
      LimitAlertAtMS?: number;
      DiskInodesFree?: number;
      DiskPressureLevel?: number;
    }
  >;
  Departments?: { Org: string; Package: string; Until: string }[];
  Nodes?: {
    ID: string;
    Name: string;
    Fresh: boolean;
    LastSeenAtMS?: number;
    Paused?: boolean;
    Blocker: string;
    Status: string;
    CPU: number;
    Memory: number;
    Disk: number;
  }[];
  Admin: boolean;
  Revision: number;
  Packages: Package[];
  Seats: Seat[];
  Requests: Ticket[];
  Exits: { User: string; Successor: string; At: string }[];
};
export type Person = {
  user_id: string;
  name: string;
  org_id?: string;
  email: string;
  status: string;
};
export type Org = {
  organization_unit_id: string;
  name: string;
  status: string;
};
export type Change = {
  profile?: string;
  environment?: string;
  access?: string;
  permanent?: boolean;
  days?: number;
  cpu?: number;
  memory_gib?: number;
  action: string;
  reason: string;
  user?: string;
  source?: string;
  until?: string;
  role?: string;
  nodes?: { id: string }[];
  repos?: { id: string; access: string }[];
};
export const active = (until: string) =>
  !until || Date.parse(until) > Date.now();
export function grants(p: Plan, user: string) {
  const ids = new Set(
    p.Requests.filter(
      (a) =>
        (a.Package || a.Repo) &&
        a.User === user &&
        a.State === "approved" &&
        active(a.Until),
    ).flatMap((a) =>
      a.Package
        ? (p.Packages.find((g) => g.Name === a.Package)?.Repos.map(
            (r) => r.ID,
          ) ?? [])
        : [a.Repo],
    ),
  );
  for (const seat of p.Seats)
    if (seat.User === user && active(seat.Until))
      p.Packages.find((pkg) => pkg.Name === seat.Package)?.Repos.forEach((r) =>
        ids.add(r.ID),
      );
  return ids;
}
export function normalize(p: Plan): Plan {
  return {
    ...p,
    Packages: p.Packages ?? [],
    Seats: p.Seats ?? [],
    Requests: p.Requests ?? [],
    Exits: p.Exits ?? [],
  };
}
type Binding = {
  repository_binding_id: string;
  repository_path: string;
  access: string;
};
const control = "praxis-control",
  identity = "praxis-identity",
  base = "/api/control-management/v1/",
  members = "/api/identity-management/v1/members";
export function delivery(
  session: IdentitySession,
  modules: ConsoleSourceModule[],
  signal: AbortSignal,
  personal = false,
) {
  const caps = new Set(session.permissions?.map((p) => p.split(";")[0]));
  const admin =
    projectAdmin(caps) &&
    !(
      personal &&
      caps.has("code.workspaces.read") &&
      caps.has("code.workspaces.manage")
    );
  const pluginDenied = Error("请联系管理员开放个人插件目录");
  const path = base + (admin ? "projects" : "my-projects");
  async function call(
    owner: string,
    url: string,
    data?: unknown,
    extra: Record<string, string> = {},
    method = data === undefined ? "GET" : "POST",
  ) {
    const module = modules.find((m) => m.owner_service === owner);
    if (!module) throw Error("当前企业没有启用所需服务");
    const response = await sourceModuleRequest(
      session,
      module,
      {
        audience: owner,
        path: url,
        init: {
          method,
          headers: {
            Accept: "application/json",
            ...(method === "GET" || url.endsWith("/workspaces/command")
              ? {}
              : { "Idempotency-Key": crypto.randomUUID() }),
            ...(data === undefined
              ? {}
              : { "Content-Type": "application/json" }),
            ...extra,
          },
          body: data === undefined ? undefined : JSON.stringify(data),
        },
      },
      signal,
    );
    if (owner === "praxis-llm-usage" && url.endsWith("/topup-requests") && response.status===422)
      throw Error("尚未启用个人月度预算，请联系管理员设置后再申请。");
    if (owner === "praxis-plugins" && response.status === 403)
      throw pluginDenied;
    if (!response.ok && url.endsWith("/invitations") && response.status === 503)
      throw Error(
        "邀请服务当前不可用。请检查企业邮件配置并到成员管理核对账号状态。",
      );
    if (!response.ok)
      throw Error(
        (
          {
            400: "请核对输入、仓库状态和有效期",
            401: "请重新登录",
            403: "缺少权限或上游仓库尚未授权",
            409: "数据发生变化或资源冲突，请刷新后核对",
            429: "操作频繁，请稍后重试",
          } as Record<number, string>
        )[response.status] ?? "服务暂时不可用，请稍后重试",
      );
    return response;
  }
  async function list<T>(url: string, after: string) {
    const all: T[] = [];
    let cursor = "";
    do {
      const res = await (
        await call(
          identity,
          url + (cursor ? "&" + after + "=" + encodeURIComponent(cursor) : ""),
        )
      ).json();
      all.push(...res.items);
      if (!res.has_next) break;
      if (!res.next_id || cursor === String(res.next_id))
        throw Error("成员分页异常");
      cursor = String(res.next_id);
    } while (!signal.aborted);
    return all;
  }
  async function bindings() {
    const all: Repo[] = [];
    for (let page = 1; ; page++) {
      const result = await (
        await call(
          control,
          base +
            "repository-bindings?page=" +
            page +
            "&page_size=100&sort=updated_at&direction=desc&active=true",
        )
      ).json();
      all.push(
        ...result.items.map((b: Binding) => ({
          ID: b.repository_binding_id,
          Path: b.repository_path,
          Access: b.access,
        })),
      );
      if (all.length >= result.total || !result.items.length) return all;
    }
  }
  async function plan() {
    return normalize(await (await call(control, path)).json());
  }
  async function change(p: Plan, input: Change) {
    return normalize(
      await (
        await call(control, path, { ...input, revision: String(p.Revision) })
      ).json(),
    );
  }
  async function invite(
    name: string,
    email: string,
    org: string,
    direct: boolean,
  ) {
    const key = "praxis-identity_member_" + crypto.randomUUID();
    const result = await (
      await call(
        identity,
        direct ? members : members + "/invitations",
        {
          user_id: "user_" + crypto.randomUUID().replaceAll("-", ""),
          name: name.trim(),
          email: email.trim().toLowerCase(),
          account_type: "human",
          locale: "zh-CN",
          org_id: org,
          worker_type: "employee",
          status: "active",
        },
        {
          "Idempotency-Key": key,
          "Builder-Task-ID": "member-create." + key,
          "Expected-Schema-Hash": "empty",
        },
      )
    ).json();
    return {
      user: result.user_id as string,
      initial: direct ? (result.initial_password as string) : undefined,
      sent: !direct && result.invitation.status === "sent",
    };
  }
  const person = (id: string) => members + "/" + encodeURIComponent(id);
  async function disable(id: string) {
    await call(identity, person(id) + "/disable", undefined, {}, "POST");
  }
  async function impact(id: string) {
    return (
      await call(identity, person(id) + "/disable-impact")
    ).json() as Promise<{
      sessions_will_be_revoked: boolean;
      active_entitlement_role_ids: string[];
      profile_bindings: unknown[];
    }>;
  }
  const workspaceCommand = async (
    command: string,
    params: Record<string, unknown>,
  ) =>
    (
      await call(
        control,
        "/api/code/v1/workspaces/command",
        { command, params },
        params.commandId ? { "Idempotency-Key": String(params.commandId) } : {},
      )
    ).json();

  async function topups(page: number, status?: string) {
    const res = await call(
      "praxis-llm-usage",
      "/api/usage-management/v1/topup-requests?scope=own&page=" +
        page +
        "&page_size=20" +
        (status ? "&status=" + encodeURIComponent(status) : ""),
    );
    return (await res.json()) as {
      items: {
        request_id: string;
        reason: string;
        requested_delta_units: number;
        status: string;
        target_period: string;
        review_note: string;
      }[];
      total: number;
    };
  }
  async function requestQuota(amount: number, reason: string) {
    await call("praxis-llm-usage", "/api/usage-management/v1/topup-requests", {
      scope_type: "user",
      subject_id: session.user.id,
      requested_delta_units: amount,
      reason,
    });
  }
  async function start(p: Plan, source: string, step: (v: string) => void) {
    step("正在检查仓库和开发环境");
    const target = await (
      await call(control, base + "my-projects", {
        action: "start",
        reason: "本人启动工作区",
        source,
        revision: String(p.Revision),
      })
    ).json();
    const cmd = workspaceCommand;
    let cursor: string | null = null;
    let ws:
      | { workspaceId: string; status: string; spec: { environmentId: string } }
      | undefined;
    do {
      const result = await cmd("list", { cursor, limit: 100 });
      ws = result.data.items.find(
        (i: typeof ws) =>
          i?.spec.environmentId === target.environment &&
          i?.status !== "deleting",
      );
      cursor = result.data.nextCursor;
    } while (!ws && cursor);
    const workspaceId = ws?.workspaceId ?? target.workspace;
    if (!ws)
      await cmd("create", {
        commandId: "create-" + workspaceId,
        workspaceId,
        spec: {
          environmentId: target.environment,
          displayName:
            "" +
            p.Packages.flatMap((x) => x.Repos).find((r) => r.ID === source)
              ?.Path,
        },
        preferredNodeId: null,
      });
    else if (
      ["stopped", "sleeping", "failed", "unavailable"].includes(ws.status)
    )
      await cmd(ws.status === "sleeping" ? "resume" : "start", {
        workspaceId,
        commandId: crypto.randomUUID(),
      });
    step("等待开发环境就绪");
    for (let n = 0; n < 100; n++) {
      await new Promise((r) => setTimeout(r, 1500));
      const { data } = await cmd("get", { workspaceId });
      if (
        data.spec.environmentId !== target.environment ||
        data.workspaceId !== workspaceId
      )
        throw Error("开发环境不匹配");
      if (data.status === "ready" && data.activeRuntimeId)
        return workspaceId as string;
      if (["failed", "deleting"].includes(data.status))
        throw Error("启动失败，请检查仓库连接和开发机");
    }
    throw Error(
      "开发环境未就绪。请联系平台运维核对主机容量、节点心跳和仓库授权，稍后可重试并复用已有开发机。",
    );
  }
  async function workspaceTools(
    workspace: string,
    revision: number,
  ): Promise<string[]> {
    try {
      const result = await (
        await call(control, base + "my-projects", {
          action: "tools",
          revision: String(revision),
          source: workspace,
          reason: "核对本人工作区的模型与插件",
        })
      ).json();
      const agent: Record<string, string> = {
        available: "工作台已返回模型列表",
        disconnected: "编程助手尚未连接，请打开工作台完成登录",
        empty: "工作台没有可用模型，请联系管理员核对模型配置",
      };
      const plugins: Record<string, string> = {
        available: "检测到已安装的插件",
        empty: "未检测到已安装的插件，如有需要请联系管理员分配",
        failed: "插件检查失败，请联系管理员检查安装情况",
      };
      return [
        agent[result.agent] ?? "工作台模型暂时无法核对，请打开工作台重试",
        plugins[result.plugins] ??
          "当前开发机未返回插件状态，请联系运维核对运行环境版本",
      ];
    } catch {
      return ["工作区工具状态暂时无法核对，请刷新后重试"];
    }
  }
  async function checkTools() {
    const now = Date.now();
    const model = async () => {
      if (!caps.has("model.catalog.read")) return "请联系管理员开放模型目录";
      const res = await call(
        "praxis-llm-gateway",
        "/api/model-management/v1/catalog?limit=1",
      );
      const { items } = await res.json();
      if (!Array.isArray(items)) throw Error();
      if (!items.length) return "没有可见模型，请联系管理员发布模型";
      return caps.has("model.invoke")
        ? "有可见模型，实际调用需在工作台验证"
        : "请联系管理员授予模型调用权限";
    };
    const quota = async () => {
      if (!caps.has("usage.own.read")) return "请联系管理员确认个人额度";
      const res = await call(
        "praxis-llm-usage",
        "/api/usage-management/v1/me/overview?from_ms=" +
          (now - 86400000) +
          "&to_ms=" +
          now,
      );
      const { balance } = await res.json();
      if (!Number.isSafeInteger(balance?.remaining_credit_units)) throw Error();
      return balance.remaining_credit_units > 0
        ? "个人额度有余额"
        : "个人额度无余额，请联系管理员核对分配";
    };
    const plugins = async () => {
      if (!modules.some((m) => m.owner_service === "praxis-plugins"))
        return "当前未开放插件目录，请联系管理员核对";
      const response = await call(
        "praxis-plugins",
        "/api/plugins-management/v1/catalog?approved_only=true&page=1&page_size=1",
      );
      const { total } = await response.json();
      if (!Number.isSafeInteger(total) || total < 0) throw Error();
      return total > 0
        ? "本人可用插件 " + total + " 项，安装状态以工作区为准"
        : "暂无获准使用的插件，按需向管理员申请";
    };
    const results = await Promise.allSettled([model(), quota(), plugins()]);
    return results.map((r, i) =>
      r.status === "fulfilled"
        ? r.value
        : r.reason === pluginDenied
          ? pluginDenied.message
          : ["模型目录", "个人额度", "插件目录"][i] +
            "暂时无法核对，请稍后重试",
    );
  }
  return {
    workspaceCommand,
    topups,
    requestQuota,
    checkTools,
    workspaceTools,
    plan,
    change,
    bindings,
    invite,
    disable,
    impact,
    start,
    people: () => list<Person>(members + "?limit=100", "after"),
    orgs: () =>
      list<Org>(
        "/api/identity-management/v1/organization-units/?page_size=200",
        "after_id",
      ),
  };
}

export type Workspace = {
  workspaceId: string;
  status: string;
  activeRuntimeId?: string;
  spec: {
    displayName: string;
    environmentId?: string;
    repositoryBindingId?: string;
    workspaceDiskBytes?: number;
  };
};
export async function listOwnWorkspaces(api: ReturnType<typeof delivery>) {
  const values: Workspace[] = [];
  let cursor = null;
  do {
    const { data } = await api.workspaceCommand("list", { cursor, limit: 100 });
    values.push(...data.items);
    cursor = data.nextCursor;
  } while (cursor);
  return values;
}
