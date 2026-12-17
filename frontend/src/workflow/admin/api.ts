export * from "./authoring-capability-contracts";
export interface RuntimeWorkflow {
  key: string;
  name: string;
  trigger: Record<string, unknown>;
  condition: Record<string, unknown>;
  action: Record<string, unknown>;
  trigger_contract?: {
    type: string;
    object_key?: string;
    field_key?: string;
    event?: string;
  };
  condition_contract?: {
    type: string;
    field?: string;
    value?: unknown;
    expression?: string;
  };
  enabled: boolean;
  priority?: number;
  retry?: { max_attempts?: number; delay_seconds?: number };
  audit_event?: string;
  graph?: RuntimeWorkflowGraph;
}

export interface RuntimeWorkflowGraphNode {
  id: string;
  type: "trigger" | "condition" | "approval" | "cc" | "action" | "agent_task";
  name: string;
  position?: { x?: number; y?: number };
  config?: Record<string, unknown>;
  contract?: {
    condition?: {
      type: string;
      field?: string;
      value?: unknown;
      expression?: string;
    };
    approval?: {
      mode: "all" | "any" | "sequential";
      title?: string;
      resolver_mode?: "union" | "first_match";
      empty_assignee_policy?: "fail" | "skip" | "admin";
      due_seconds?: number;
      reminder_action_key?: string;
      reminder_input?: Record<string, unknown>;
      escalation_seconds?: number;
      escalation_resolvers?: Array<{
        type: string;
        priority?: number;
        user_ids?: string[];
        role_key?: string;
        field?: string;
        user_field?: string;
      }>;
      resolvers: Array<{
        type: string;
        priority?: number;
        user_ids?: string[];
        role_key?: string;
        field?: string;
        user_field?: string;
      }>;
    };
    action?: {
      action_key: string;
      object_key?: string;
      record_id?: string;
      input?: Record<string, unknown>;
      output_variable?: string;
      timeout_seconds?: number;
      retry?: { max_attempts?: number; delay_seconds?: number };
      on_error?: "fail" | "continue" | "error_branch";
    };
    cc?: {
      notification_action_key: string;
      resolvers: Array<{
        type: string;
        priority?: number;
        user_ids?: string[];
        role_key?: string;
        field?: string;
        user_field?: string;
      }>;
      input?: Record<string, unknown>;
    };
    agent_task?: {
      task_key: string;
      task_version: string;
      identity: { mode: "inherit" | "service"; principal_key?: string };
      input: Record<string, unknown>;
      output_variable: string;
      execution_mode: "async";
      timeout_seconds?: number;
      retry?: { max_attempts?: number; delay_seconds?: number };
      on_error?: "fail" | "continue" | "error_branch";
      allowed_objects?: string[];
      allowed_actions?: string[];
      allowed_outcomes?: string[];
    };
  };
}

export interface RuntimeWorkflowGraphEdge {
  id: string;
  source: string;
  target: string;
  branch?: string;
  label?: string;
}

export interface RuntimeWorkflowGraph {
  version: number;
  nodes: RuntimeWorkflowGraphNode[];
  edges: RuntimeWorkflowGraphEdge[];
  viewport?: { x?: number; y?: number; zoom?: number };
}

export interface WorkflowValidationIssue {
  severity: "error" | "warning";
  code: string;
  message_key: string;
  message: string;
  field_path: string;
  node_id?: string;
  edge_id?: string;
  params?: Record<string, string>;
  capability_key: string;
  contract_version: string;
  diagnostic?: string;
}
export type Role = { id: string; code: string; name: string };
export type OrgUser = { id: string; name: string };
export type RuntimeObjectField = {
  type: string;
  key: string;
  name: string;
  label: string;
};
export type RuntimeObjectSchema = {
  key: string;
  name: string;
  fields: RuntimeObjectField[];
};
export interface RuntimeSchema {
  objects: RuntimeObjectSchema[];
  actions: { key: string; label: string; object_key: string }[];
  agents: { key: string; enabled: boolean }[];
  agent_tasks: {
    side_effect_mode: string;
    contract_version?: string;
    allowed_outcomes?: string[];
    key: string;
    agent_key: string;
    version: string;
    name?: string;
    enabled: boolean;
    allowed_objects: string[];
    allowed_actions: string[];
  }[];
  agent_service_principals: {
    rotation_version?: number;
    user_id?: string;
    key: string;
    role_key: string;
    enabled: boolean;
  }[];
}
export type RuntimeAgentTaskDefinition = RuntimeSchema["agent_tasks"][number];
export type RuntimeAgentServicePrincipal =
  RuntimeSchema["agent_service_principals"][number];
