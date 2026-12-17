import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import {
  Activity,
  CheckCircle2,
  GitBranch,
  Share2,
  Sparkles,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { RuntimeWorkflowGraphNode } from "./api";
import { useI18n } from "./i18n";
import { cn } from "@/lib/utils";

export type WorkflowNodeType = RuntimeWorkflowGraphNode["type"];
export type WorkflowCanvasNodeData = {
  label: string;
  kind: WorkflowNodeType;
  config: Record<string, unknown>;
};
export type WorkflowCanvasNode = Node<WorkflowCanvasNodeData>;

export const WORKFLOW_NODE_ICONS: Record<WorkflowNodeType, LucideIcon> = {
  trigger: Zap,
  condition: GitBranch,
  approval: CheckCircle2,
  cc: Share2,
  action: Activity,
  agent_task: Sparkles,
};

export function workflowNodeLabel(
  kind: WorkflowNodeType,
  name: string,
  config?: Record<string, unknown>,
) {
  const symbols: Record<WorkflowNodeType, string> = {
    trigger: "⚡",
    condition: "◇",
    approval: "✓",
    cc: "↗",
    action: "▶",
    agent_task: "✦",
  };
  const summary = workflowNodeTechnicalSummary(kind, config);
  return `${symbols[kind]} ${name}${summary ? `\n${summary}` : ""}`;
}

function workflowNodeTechnicalSummary(
  kind: WorkflowNodeType,
  config?: Record<string, unknown>,
) {
  if (!config) return "";
  if (kind === "approval") {
    const resolvers = Array.isArray(config.resolvers)
      ? (config.resolvers as Array<Record<string, unknown>>)
      : [];
    const strategies = resolvers
      .map((resolver) => String(resolver.type || ""))
      .filter(Boolean)
      .join(" → ");
    return [
      strategies,
      String(config.resolver_mode || "first_match"),
      String(config.empty_assignee_policy || "fail"),
    ]
      .filter(Boolean)
      .join(" · ");
  }
  if (kind === "action") {
    return [String(config.action_key || ""), String(config.on_error || "fail")]
      .filter(Boolean)
      .join(" · ");
  }
  if (kind === "agent_task") {
    return [String(config.task_key || ""), String(config.identity_mode || "inherit")]
      .filter(Boolean)
      .join(" · ");
  }
  if (kind === "cc") return String(config.notification_action_key || "");
  return "";
}

const WORKFLOW_NODE_TONE: Record<WorkflowNodeType, string> = {
  trigger: "border-l-amber-500",
  condition: "border-l-violet-500",
  approval: "border-l-blue-500",
  cc: "border-l-cyan-500",
  action: "border-l-emerald-500",
  agent_task: "border-l-fuchsia-500",
};

function WorkflowCanvasNodeCard({
  data,
  selected,
}: NodeProps<WorkflowCanvasNode>) {
  const Icon = WORKFLOW_NODE_ICONS[data.kind];
  const { t } = useI18n();
  const title = String(data.config.name || data.kind);
  const resolver = (
    Array.isArray(data.config.resolvers) ? data.config.resolvers[0] : undefined
  ) as Record<string, unknown> | undefined;
  const resolverType = String(resolver?.type || "manager_of");
  const approvalSummary =
    resolverType === "initiator_manager"
      ? t("workflow.designer.resolver.initiatorManager")
      : resolverType === "record_field"
        ? t("workflow.designer.resolver.recordField")
        : resolverType === "role"
          ? t("workflow.designer.resolver.role")
          : resolverType === "users"
            ? t("workflow.designer.resolver.users")
            : t("workflow.designer.resolver.managerOf");
  const summary =
    data.kind === "approval"
      ? approvalSummary
      : data.kind === "action"
        ? t("workflow.designer.summary.businessAction")
        : data.kind === "agent_task"
          ? t("workflow.designer.summary.agentTask")
        : data.kind === "cc"
          ? t("workflow.designer.summary.notification")
          : data.kind === "condition"
            ? t("workflow.designer.summary.condition")
            : t("workflow.designer.summary.trigger");
  return (
    <div
      className={cn(
        "w-[188px] rounded-lg border border-l-4 bg-background px-3 py-2.5 shadow-sm transition-[box-shadow,border-color] duration-150",
        WORKFLOW_NODE_TONE[data.kind],
        selected
          ? "border-primary/60 shadow-md ring-2 ring-primary/15"
          : "hover:shadow-md",
      )}
    >
      {data.kind !== "trigger" ? (
        <Handle
          type="target"
          position={Position.Left}
          className="!size-2.5 !border-2 !border-background !bg-muted-foreground"
        />
      ) : null}
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md bg-muted text-foreground">
          <Icon className="size-3.5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-bold leading-5 text-foreground">
            {title}
          </p>
          <p className="mt-0.5 line-clamp-2 min-h-8 text-[11px] leading-4 text-muted-foreground">
            {summary || data.kind}
          </p>
        </div>
      </div>
      <Handle
        type="source"
        position={Position.Right}
        className="!size-2.5 !border-2 !border-background !bg-primary"
      />
    </div>
  );
}

export const workflowNodeTypes = { workflowNode: WorkflowCanvasNodeCard };
