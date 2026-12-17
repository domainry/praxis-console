export type Target = { ID: string; Name: string };
export type Source = {
  Key: string;
  Name: string;
  Metric: string;
  Result: string;
  Waiting: number;
  Issue: string;
};
export type Step = {
  Kind: string;
  Name: string;
  Mode: string;
  Members: Target[];
};
export type Definition = {
  Graph?: import("./admin/api").RuntimeWorkflow;
  Source?: string;
  Name: string;
  Description: string;
  Metric: string;
  Steps: Step[];
};
export type Flow = {
  ID: string;
  Revision: number;
  Version: number;
  Draft: Definition | null;
  Live: Definition | null;
  Enabled: boolean;
  Updated: number;
  Editor: string;
};
export type History = {
  User: string;
  Name: string;
  Step: number;
  Action: string;
  Comment: string;
  At: number;
};
export type Item = {
  OpenTasks?: { ID: string; User: string; Step: number; Due: number }[];
  Business?: {
    Result?: string;
    Source: string;
    ID: string;
    Period: string;
    RequiresTools: boolean;
    Tools: string[];
    Details: string[];
  };
  Tools?: string[];
  Execution?: string;
  Copied?: boolean;
  Due?: number;
  ID: string;
  Title: string;
  Reason: string;
  Applicant: string;
  ApplicantName: string;
  State: string;
  CanReview: boolean;
  Reviewed: boolean;
  Created: number;
  Revision: number;
  Current: number;
  Version: number;
  Snapshot: Definition;
  Events: History[];
  Value: number;
};
export type View = {
  Sources?: Source[];
  Warnings?: string[];
  History?: Record<string, Flow[]>;
  Admin: boolean;
  Flows: Flow[];
  Items: Item[];
};
export const time = (n: number) =>
  n
    ? new Date(n).toLocaleString("zh-CN", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";
export const names = (s: Step) =>
  s.Members.map((m) => m.Name).join("、") || "未分配";
export const states: Record<string, string> = {
  pending: "审批中",
  approved: "已通过",
  rejected: "已驳回",
  cancelled: "已撤回",
  revoked: "已收回",
  completed: "已完成",
  expired: "已到期",
};
export const actions: Record<string, string> = {
  branch: "条件判断",
  escalate: "超时转交",
  cc: "抄送",
  retry: "重试执行",
  approve: "通过",
  reject: "驳回",
  submit: "发起申请",
  skip: "跳过",
  cancel: "撤回",
  revoke: "撤销授权",
};
export function errorText(e: unknown) {
  return e instanceof Error && /[\u4e00-\u9fa5]/.test(e.message)
    ? e.message
    : "暂时无法完成操作，请刷新后重试";
}
