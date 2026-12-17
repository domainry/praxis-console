import type {
  RuntimeSchema,
  RuntimeAuthoringCapabilityContract,
  RuntimeWorkflow,
  RuntimeWorkflowGraphNode,
} from "./api";
import type { OrgUser, Role } from "./api";
import type { Edge } from "@xyflow/react";
import {
  layoutWorkflowGraph,
  workflowCanvasEdge,
  workflowNodeLabel,
  type WorkflowCanvasNode,
  type WorkflowNodeType,
} from "./workflow-designer-canvas";

export interface WorkflowDesignerDialogProps {
  workflow?: RuntimeWorkflow;
  initialWorkflow?: RuntimeWorkflow;
  schema: RuntimeSchema;
  users: OrgUser[];
  roles: Role[];
  authoringContract: RuntimeAuthoringCapabilityContract;
  allowAdvanced?: boolean;
  readOnly?: boolean;
  versionLabel?: string;
  versionOptions?: Array<{
    id: string;
    label: string;
    status: "draft" | "published" | "archived";
  }>;
  selectedVersionID?: string;
  onVersionChange?: (versionID: string) => void;
  saving: boolean;
  canEnable?: boolean;
  onClose: () => void;
  onSave: (workflow: RuntimeWorkflow, reason: string) => Promise<void>;
  onSaveAndEnable?: (
    workflow: RuntimeWorkflow,
    reason: string,
  ) => Promise<void>;
  onSimulate?: (workflow: RuntimeWorkflow, reason: string) => Promise<void>;
}

export function workflowCanvasFromDefinition(definition?: RuntimeWorkflow): {
  nodes: WorkflowCanvasNode[];
  edges: Edge[];
} {
  const graphNodes = definition?.graph?.nodes ?? [];
  const graphEdges = definition?.graph?.edges ?? [];
  if (definition && graphNodes.length) {
    const edges = graphEdges.map((edge) =>
      workflowCanvasEdge({
        id: edge.id,
        source: edge.source,
        target: edge.target,
        label: edge.label || edge.branch,
        data: { branch: edge.branch },
      }),
    );
    const nodes = graphNodes.map((node, index) => ({
      id: node.id,
      type: "workflowNode",
      position: {
        x: Number(node.position?.x ?? index * 220),
        y: Number(node.position?.y ?? 120),
      },
      data: {
        label: workflowNodeLabel(
          node.type,
          node.name,
          workflowNodeEditorConfig(node, definition),
        ),
        kind: node.type,
        config: workflowNodeEditorConfig(node, definition),
      },
    }));
    return {
      nodes: graphNodes.every(
        (n) => n.position?.x != null && n.position?.y != null,
      )
        ? nodes
        : layoutWorkflowGraph(nodes, edges),
      edges,
    };
  }
  if (definition) {
    return {
      nodes: layoutWorkflowGraph(
        [
          {
            id: "trigger",
            type: "workflowNode",
            position: { x: 40, y: 120 },
            data: {
              label: workflowNodeLabel("trigger", "Trigger"),
              kind: "trigger",
              config: { ...definition.trigger, name: "Trigger" },
            },
          },
          {
            id: "action",
            type: "workflowNode",
            position: { x: 320, y: 120 },
            data: {
              label: workflowNodeLabel("action", "Action"),
              kind: "action",
              config: { ...definition.action, name: "Action" },
            },
          },
        ],
        [{ id: "trigger-action", source: "trigger", target: "action" }],
      ),
      edges: [
        workflowCanvasEdge({
          id: "trigger-action",
          source: "trigger",
          target: "action",
        }),
      ],
    };
  }
  return {
    nodes: [
      {
        id: "trigger",
        type: "workflowNode",
        position: { x: 40, y: 120 },
        data: {
          label: workflowNodeLabel("trigger", "Trigger"),
          kind: "trigger",
          config: { name: "Trigger", type: "event", event: "manual" },
        },
      },
    ],
    edges: [],
  };
}

export function workflowDefinitionFromCanvas({
  nodes,
  edges,
  key,
  name,
  enabled,
  source,
}: {
  nodes: WorkflowCanvasNode[];
  edges: Edge[];
  key: string;
  name: string;
  enabled: boolean;
  source?: RuntimeWorkflow;
}): RuntimeWorkflow {
  const graphNodes = nodes.map((node) => ({
    id: node.id,
    type: node.data.kind,
    name: String(node.data.config.name || node.data.kind),
    position: { x: node.position.x, y: node.position.y },
    config: Object.fromEntries(
      Object.entries(node.data.config).filter(
        ([configKey]) => configKey !== "name",
      ),
    ),
  }));
  const triggerNode = graphNodes.find((node) => node.type === "trigger");
  const conditionNode = graphNodes.find((node) => node.type === "condition");
  return {
    key: key.trim(),
    name: name.trim(),
    enabled,
    trigger: { type: "event", ...(triggerNode?.config ?? {}) },
    condition: conditionNode?.config ?? {},
    action: { type: "workflow_graph", graph_version: 2 },
    trigger_contract: workflowTriggerContract(triggerNode?.config ?? {}),
    condition_contract: workflowConditionContract(conditionNode?.config ?? {}),
    graph: {
      version: 2,
      nodes: graphNodes.map((node) => ({
        ...node,
        config: undefined,
        contract: workflowNodeContract(node.type, node.config),
      })),
      edges: edges.map((edge) => ({
        id: edge.id,
        source: edge.source,
        target: edge.target,
        branch:
          typeof edge.data?.branch === "string" ? edge.data.branch : undefined,
        label: typeof edge.label === "string" ? edge.label : undefined,
      })),
    },
    retry: source?.retry ?? { max_attempts: 3, delay_seconds: 60 },
    audit_event: source?.audit_event || "workflow_graph_executed",
  };
}

export function workflowNodeEditorConfig(
  node: RuntimeWorkflowGraphNode,
  definition: RuntimeWorkflow,
): Record<string, unknown> {
  const config: Record<string, unknown> = {
    ...(node.config ?? {}),
    name: node.name,
  };
  if (node.type === "trigger") {
    Object.assign(config, definition.trigger_contract ?? definition.trigger);
  }
  if (node.type === "condition") {
    Object.assign(
      config,
      node.contract?.condition ??
        definition.condition_contract ??
        definition.condition,
    );
  }
  if (node.contract?.approval) {
    Object.assign(config, {
      mode: node.contract.approval.mode,
      resolver_mode: node.contract.approval.resolver_mode ?? "first_match",
      empty_assignee_policy:
        node.contract.approval.empty_assignee_policy ?? "fail",
      due_seconds: node.contract.approval.due_seconds ?? 0,
      reminder_action_key: node.contract.approval.reminder_action_key ?? "",
      escalation_seconds: node.contract.approval.escalation_seconds ?? 0,
      escalation_role_key:
        node.contract.approval.escalation_resolvers?.find(
          (resolver) => resolver.type === "role",
        )?.role_key ?? "",
      resolvers: (node.contract.approval.resolvers ?? []).map(
        (resolver, index) => ({
          ...resolver,
          type:
            resolver.type === "variable_user" ? "record_field" : resolver.type,
          priority: resolver.priority ?? index + 1,
        }),
      ),
    });
  }
  if (node.contract?.action) {
    Object.assign(config, node.contract.action, {
      input_json: JSON.stringify(node.contract.action.input ?? {}, null, 2),
      retry_max_attempts: node.contract.action.retry?.max_attempts ?? 1,
      retry_delay_seconds: node.contract.action.retry?.delay_seconds ?? 0,
    });
  }
  if (node.contract?.cc) {
    Object.assign(config, {
      notification_action_key: node.contract.cc.notification_action_key,
      resolvers: (node.contract.cc.resolvers ?? []).map((resolver, index) => ({
        ...resolver,
        type:
          resolver.type === "variable_user" ? "record_field" : resolver.type,
        priority: resolver.priority ?? index + 1,
      })),
    });
  }
  if (node.contract?.agent_task) {
    Object.assign(config, {
      task_key: node.contract.agent_task.task_key,
      task_version: node.contract.agent_task.task_version,
      identity_mode: node.contract.agent_task.identity.mode,
      principal_key: node.contract.agent_task.identity.principal_key ?? "",
      input_json: JSON.stringify(node.contract.agent_task.input ?? {}, null, 2),
      output_variable: node.contract.agent_task.output_variable,
      execution_mode: node.contract.agent_task.execution_mode,
      timeout_seconds: node.contract.agent_task.timeout_seconds ?? 0,
      retry_max_attempts: node.contract.agent_task.retry?.max_attempts ?? 1,
      retry_delay_seconds: node.contract.agent_task.retry?.delay_seconds ?? 0,
      on_error: node.contract.agent_task.on_error ?? "fail",
    });
  }
  return config;
}

export function workflowTriggerContract(config: Record<string, unknown>) {
  return {
    type: String(config.type || "manual"),
    object_key: String(config.object_key || ""),
    field_key: String(config.field_key || config.field || ""),
    event: String(config.event || ""),
  };
}

export function workflowConditionContract(config: Record<string, unknown>) {
  if (!config.type) return { type: "always" };
  return {
    type: String(config.type),
    field: String(config.field || ""),
    value:
      config.field === "value" && config.value !== ""
        ? Number(config.value)
        : config.value,
  };
}

export function workflowNodeContract(
  kind: WorkflowNodeType,
  config: Record<string, unknown>,
): RuntimeWorkflowGraphNode["contract"] {
  const resolvers = (
    Array.isArray(config.resolvers) ? config.resolvers : []
  ).map((value, index) => {
    const resolver = value as Record<string, unknown>;
    return {
      type:
        resolver.type === "record_field"
          ? "variable_user"
          : String(resolver.type || "variable_user"),
      priority: Number(resolver.priority || index + 1),
      user_ids: Array.isArray(resolver.user_ids)
        ? resolver.user_ids.map(String)
        : [],
      role_key: String(resolver.role_key || ""),
      field: String(resolver.field || ""),
      user_field: String(resolver.user_field || ""),
    };
  });
  if (kind === "condition") {
    return { condition: workflowConditionContract(config) };
  }
  if (kind === "approval") {
    return {
      approval: {
        mode: String(config.mode || "any") as "all" | "any" | "sequential",
        resolver_mode: String(config.resolver_mode || "first_match") as
          "union" | "first_match",
        empty_assignee_policy: String(
          config.empty_assignee_policy || "fail",
        ) as "fail" | "skip" | "admin",
        resolvers,
        due_seconds: Number(config.due_seconds || 0),
        reminder_action_key: String(config.reminder_action_key || ""),
        escalation_seconds: Number(config.escalation_seconds || 0),
        escalation_resolvers: config.escalation_role_key
          ? [{ type: "role", role_key: String(config.escalation_role_key) }]
          : [],
      },
    };
  }
  if (kind === "action") {
    return {
      action: {
        action_key: String(config.action_key || ""),
        object_key: String(config.object_key || ""),
        input: parseWorkflowActionInput(config.input_json),
        output_variable: String(config.output_variable || ""),
        timeout_seconds: Number(config.timeout_seconds || 0),
        retry: {
          max_attempts: Number(config.retry_max_attempts || 1),
          delay_seconds: Number(config.retry_delay_seconds || 0),
        },
        on_error: String(config.on_error || "fail") as
          "fail" | "continue" | "error_branch",
      },
    };
  }
  if (kind === "cc") {
    return {
      cc: {
        notification_action_key: String(config.notification_action_key || ""),
        resolvers,
      },
    };
  }
  if (kind === "agent_task") {
    return {
      agent_task: {
        task_key: String(config.task_key || ""),
        task_version: String(config.task_version || ""),
        identity: {
          mode: String(config.identity_mode || "inherit") as
            "inherit" | "service",
          principal_key:
            config.identity_mode === "service"
              ? String(config.principal_key || "")
              : undefined,
        },
        input: parseWorkflowActionInput(config.input_json),
        output_variable: String(config.output_variable || ""),
        execution_mode: "async",
        timeout_seconds: Number(config.timeout_seconds || 0),
        retry: {
          max_attempts: Number(config.retry_max_attempts || 1),
          delay_seconds: Number(config.retry_delay_seconds || 0),
        },
        on_error: String(config.on_error || "fail") as
          "fail" | "continue" | "error_branch",
      },
    };
  }
  return undefined;
}

export function parseWorkflowActionInput(
  value: unknown,
): Record<string, unknown> {
  if (typeof value !== "string" || !value.trim()) return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed
      : {};
  } catch {
    return {};
  }
}
