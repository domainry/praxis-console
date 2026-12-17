import type { RuntimeSchema, RuntimeWorkflowGraphNode } from "./api";

export interface WorkflowAgentTaskDesignIssue {
  nodeID: string;
  code: string;
  severity: "error" | "warning";
  params?: Record<string, string>;
}

export function validateWorkflowAgentTaskDesign(
  nodes: RuntimeWorkflowGraphNode[],
  schema: RuntimeSchema,
): WorkflowAgentTaskDesignIssue[] {
  const tasks = new Map((schema.agent_tasks ?? []).map((task) => [task.key, task]));
  const principals = new Map((schema.agent_service_principals ?? []).map((principal) => [principal.key, principal]));
  const agents = new Map((schema.agents ?? []).map((agent) => [agent.key, agent]));
  const objects = new Set((schema.objects ?? []).map((object) => object.key));
  const actions = new Set((schema.actions ?? []).map((action) => action.key));
  const issues: WorkflowAgentTaskDesignIssue[] = [];
  for (const node of nodes) {
    if (node.type !== "agent_task") continue;
    const contract = node.contract?.agent_task;
    if (!contract) {
      issues.push({ nodeID: node.id, code: "workflow.designer.agentValidation.contractRequired", severity: "error" });
      continue;
    }
    const task = tasks.get(contract.task_key);
    if (!task || !task.enabled || task.version !== contract.task_version) {
      issues.push({ nodeID: node.id, code: "workflow.designer.agentValidation.taskUnavailable", severity: "error", params: { task: contract.task_key } });
      continue;
    }
    if (!agents.get(task.agent_key)?.enabled) {
      issues.push({ nodeID: node.id, code: "workflow.designer.agentValidation.agentUnavailable", severity: "error", params: { agent: task.agent_key } });
    }
    for (const objectKey of task.allowed_objects ?? []) if (!objects.has(objectKey)) {
      issues.push({ nodeID: node.id, code: "workflow.designer.agentValidation.objectUnavailable", severity: "error", params: { object: objectKey } });
    }
    for (const actionKey of task.allowed_actions ?? []) if (!actions.has(actionKey)) {
      issues.push({ nodeID: node.id, code: "workflow.designer.agentValidation.actionUnavailable", severity: "error", params: { action: actionKey } });
    }
    if (contract.identity.mode === "service") {
      const principal = principals.get(contract.identity.principal_key ?? "");
      if (!principal?.enabled) issues.push({ nodeID: node.id, code: "workflow.designer.agentValidation.servicePrincipalUnavailable", severity: "error" });
      issues.push({ nodeID: node.id, code: "workflow.designer.agentValidation.serviceIdentityRisk", severity: "warning" });
    }
    if (task.side_effect_mode !== "analysis_only") {
      issues.push({ nodeID: node.id, code: "workflow.designer.agentValidation.sideEffectRisk", severity: "warning", params: { mode: task.side_effect_mode } });
    }
  }
  return issues;
}
