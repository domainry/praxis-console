import {
  Monitor,
  FolderGit2,
  Network,
  ClipboardList,
  Server,
} from "lucide-react";
import type { ConsoleSourceModule } from "../modules/contracts";

export function projectAdmin(caps: Set<string>) {
  return (
    caps.has("code.repository_bindings.manage") &&
    caps.has("code.repository_connections.manage") &&
    caps.has("code.repositories.read")
  );
}

export function projectRoutes(
  modules: ConsoleSourceModule[],
  caps: Set<string>,
) {
  const hasControl = modules.some((m) => m.owner_service === "praxis-control");
  const quota =
    caps.has("usage.own.read") &&
    modules.some((m) => m.owner_service === "praxis-llm-usage");
  if (!hasControl)
    return quota
      ? [
          {
            key: "work/requests",
            label: "我的申请",
            icon: ClipboardList,
            sourceOwner: "praxis-llm-usage",
          },
        ]
      : [];
  const admin = projectAdmin(caps);
  return [
    ...(caps.has("code.workspaces.read")
      ? [
          ...(!caps.has("code.environments.read")
            ? [{ key: "code/environments", label: "我的开发机", icon: Monitor }]
            : []),
          { key: "work/repositories", label: "我的仓库", icon: FolderGit2 },
        ]
      : []),
    ...(caps.has("code.workspaces.read") || admin || quota
      ? [{ key: "work/requests", label: "我的申请", icon: ClipboardList }]
      : []),
    ...(admin
      ? [
          { key: "operations/pool", label: "资源池", icon: Network },
          { key: "operations/hosts", label: "开发主机", icon: Server },
        ]
      : []),
  ].map((item) => ({ ...item, sourceOwner: "praxis-control" }));
}

const actions: Record<string, Record<string, string>> = {
  "/members": {
    join: "新人入职",
    batch: "批量分配",
    assign: "成员仓库权限",
    assets: "已授权资源",
    records: "交接记录",
    transfer: "开发机分配",
    exit: "办理离职",
  },
  "/organizations": { department: "部门授权" },
  "/code/repositories": { repository: "仓库权限" },
};
export function workflowTitle(route: string, kind: string) {
  const allowed = actions[route];
  return allowed && Object.hasOwn(allowed, kind) ? allowed[kind] : undefined;
}
