import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { RuntimeAuthoringCapabilityContract, RuntimeWorkflow } from "./api";
import {
  workflowCanvasFromDefinition,
  workflowDefinitionFromCanvas,
} from "./workflow-designer-contract";
import {
  layoutWorkflowGraph,
  workflowCanvasEdge,
} from "./workflow-designer-canvas";
import { WorkflowAuthoringOptions } from "./workflow-authoring-options";
import { WorkflowDesignerValidationError, workflowValidationIssue, workflowValidationNodeID } from './workflow-validation-focus'
import type { WorkflowValidationIssue } from './api'
import { validateWorkflowAgentTaskDesign } from './workflow-agent-task-validation'

const publishedWorkflow: RuntimeWorkflow = {
  key: "leave_request_approval",
  name: "Leave request approval",
  enabled: true,
  trigger: {
    type: "field_changed",
    object_key: "leave_request",
    field_key: "status",
  },
  condition: { type: "field_equals", field: "status", value: "submitted" },
  action: { type: "workflow_graph", graph_version: 2 },
  trigger_contract: {
    type: "field_changed",
    object_key: "leave_request",
    field_key: "status",
    event: "",
  },
  condition_contract: {
    type: "field_equals",
    field: "status",
    value: "submitted",
  },
  graph: {
    version: 2,
    nodes: [
      {
        id: "trigger",
        type: "trigger",
        name: "Submitted",
        position: { x: 0, y: 0 },
      },
      {
        id: "condition",
        type: "condition",
        name: "Status is submitted",
        position: { x: 200, y: 0 },
        contract: {
          condition: {
            type: "field_equals",
            field: "status",
            value: "submitted",
          },
        },
      },
      {
        id: "approval",
        type: "approval",
        name: "Manager approval",
        position: { x: 400, y: 0 },
        contract: {
          approval: {
            mode: "any",
            resolver_mode: "first_match",
            empty_assignee_policy: "fail",
            resolvers: [
              {
                type: "manager_of",
                priority: 1,
                user_field: "employee_user",
              },
            ],
            due_seconds: 86400,
            reminder_action_key: "leave_request.remind_approval",
            escalation_seconds: 172800,
            escalation_resolvers: [{ type: "role", role_key: "hr_admin" }],
          },
        },
      },
      {
        id: "action",
        type: "action",
        name: "Approve leave",
        position: { x: 600, y: 0 },
        contract: {
          action: {
            action_key: "leave_request.approve",
            object_key: "leave_request",
            input: { status: "approved" },
            output_variable: "approved_leave",
            timeout_seconds: 30,
            retry: { max_attempts: 2, delay_seconds: 10 },
            on_error: "fail",
          },
        },
      },
      {
        id: "cc",
        type: "cc",
        name: "Notify employee",
        position: { x: 800, y: 0 },
        contract: {
          cc: {
            notification_action_key: "leave_request.notify_result",
            resolvers: [
              { type: "record_field", priority: 1, field: "employee_user" },
            ],
          },
        },
      },
    ],
    edges: [
      { id: "e1", source: "trigger", target: "condition" },
      {
        id: "e2",
        source: "condition",
        target: "approval",
        branch: "true",
        label: "true",
      },
      {
        id: "e3",
        source: "approval",
        target: "action",
        branch: "approved",
        label: "approved",
      },
      { id: "e4", source: "action", target: "cc" },
    ],
  },
  retry: { max_attempts: 3, delay_seconds: 60 },
  audit_event: "leave_request_workflow_completed",
};

function normalizePublishedWorkflow(workflow: RuntimeWorkflow) {
  const canvas = workflowCanvasFromDefinition(workflow);
  return workflowDefinitionFromCanvas({
    nodes: canvas.nodes,
    edges: canvas.edges,
    key: workflow.key,
    name: workflow.name,
    enabled: workflow.enabled,
    source: workflow,
  });
}

describe("workflow designer Graph V2 contract", () => {
  it('focuses Runtime validation issues on their node or edge source', () => {
    const nodes = [{ id: 'approval_1', data: { kind: 'approval' } }, { id: 'action_1', data: { kind: 'action' } }] as never[]
    const edges = [{ id: 'edge_1', source: 'approval_1', target: 'action_1' }] as never[]
    const nodeIssue = { severity: 'error', code: 'invalid', message_key: 'invalid', message: 'invalid', field_path: 'graph.nodes[action_1].contract.action.action_key', capability_key: 'workflow.node.action', contract_version: 'runtime-authoring-v1' } satisfies WorkflowValidationIssue
    expect(workflowValidationNodeID(nodeIssue, nodes, edges)).toBe('action_1')
    const edgeIssue = { ...nodeIssue, field_path: 'graph.edges[edge_1]', edge_id: 'edge_1' }
    expect(workflowValidationNodeID(edgeIssue, nodes, edges)).toBe('approval_1')
    expect(workflowValidationIssue(new WorkflowDesignerValidationError(nodeIssue))).toBe(nodeIssue)
  })
  it("derives node, resolver, approval and error-policy options from the Runtime contract", () => {
    const contract = {
      contract_version: "runtime-authoring-v1", runtime_version: "runtime-v1", contract_hash: "hash",
      instance: { object_keys: [], action_keys: [], workflow_keys: [], report_keys: [], connector_operations: [] },
      domains: [{ key: "workflow", capabilities: [
        { key: "workflow.graph_v2", status: "supported", lifecycle: "draft", parameters: [{ key: "node_type", type: "string", enum: ["trigger", "future_node"] }] },
        { key: "workflow.trigger_contract", status: "supported", lifecycle: "draft", parameters: [{ key: "type", type: "string", enum: ["manual"] }] },
        { key: "workflow.condition_contract", status: "supported", lifecycle: "draft", parameters: [{ key: "type", type: "string", enum: ["always"] }] },
        { key: "workflow.assignee_resolver", status: "supported", lifecycle: "draft", parameters: [{ key: "type", type: "string", enum: ["role", "users"] }] },
        { key: "workflow.node.approval", status: "supported", lifecycle: "draft", parameters: [{ key: "mode", type: "string", enum: ["any"] }, { key: "resolver_mode", type: "string", enum: ["union"], default: "union" }, { key: "empty_assignee_policy", type: "string", enum: ["fail"] }] },
        { key: "workflow.node.action", status: "supported", lifecycle: "draft", parameters: [{ key: "on_error", type: "string", enum: ["error_branch"] }] },
      ] }],
    } satisfies RuntimeAuthoringCapabilityContract;
    const options = new WorkflowAuthoringOptions(contract);
    expect(options.resolverTypes).toEqual(["role", "users"]);
    expect(options.approvalModes).toEqual(["any"]);
    expect(options.actionErrorPolicies).toEqual(["error_branch"]);
    expect(options.defaultValue("workflow.node.approval", "resolver_mode", "first_match")).toBe("union");
    expect(options.compatibilityGaps(["trigger"], ["role"])).toEqual(expect.arrayContaining(["node_type:future_node", "resolver_type:users"]));
  });

  it("keeps dedicated property panels contract-driven", () => {
    const approval = readFileSync("src/workflow/admin/workflow-approval-properties.tsx", "utf8");
    const assignee = readFileSync("src/workflow/admin/workflow-assignee-fields.tsx", "utf8");
    const action = readFileSync("src/workflow/admin/workflow-business-action-properties.tsx", "utf8");
    expect(approval).toContain("authoring.approvalModes.map");
    expect(approval).toContain("authoring.emptyAssigneePolicies.map");
    expect(assignee).toContain("resolverTypes.map");
    expect(action).toContain("errorPolicies.map");
    expect(approval).not.toContain('<SelectItem value="sequential">');
    expect(action).not.toContain('<SelectItem value="error_branch">');
  });

  it("preserves every domain node contract and branch through conversion", () => {
    const normalized = normalizePublishedWorkflow(publishedWorkflow);

    expect(normalized.graph?.nodes.map((node) => node.type)).toEqual([
      "trigger",
      "condition",
      "approval",
      "action",
      "cc",
    ]);
    expect(
      normalized.graph?.nodes.find((node) => node.type === "approval")?.contract
        ?.approval,
    ).toMatchObject({
      mode: "any",
      resolver_mode: "first_match",
      empty_assignee_policy: "fail",
      due_seconds: 86400,
      escalation_seconds: 172800,
    });
    expect(
      normalized.graph?.nodes.find((node) => node.type === "action")?.contract
        ?.action,
    ).toMatchObject({
      action_key: "leave_request.approve",
      input: { status: "approved" },
      retry: { max_attempts: 2, delay_seconds: 10 },
      on_error: "fail",
    });
    expect(normalized.graph?.edges[1]).toMatchObject({
      branch: "true",
      label: "true",
    });
  });

  it("round-trips the typed Agent Task node contract", () => {
    const workflow: RuntimeWorkflow = {
      ...publishedWorkflow,
      graph: {
        version: 2,
        nodes: [{
          id: "agent",
          type: "agent_task",
          name: "Screen resume",
          contract: { agent_task: {
            task_key: "hr.resume_screening",
            task_version: "1.0.0",
            identity: { mode: "service", principal_key: "hr-automation" },
            input: { candidate_id: "{{record.id}}" },
            output_variable: "screening",
            execution_mode: "async",
            timeout_seconds: 120,
            retry: { max_attempts: 3, delay_seconds: 5 },
            on_error: "error_branch",
          } },
        }],
        edges: [],
      },
    };
    expect(normalizePublishedWorkflow(workflow).graph?.nodes[0].contract?.agent_task).toEqual(
      workflow.graph?.nodes[0].contract?.agent_task,
    );
  });

  it("reports unavailable references and service identity risks before save", () => {
    const nodes = [{
      id: "agent",
      type: "agent_task",
      name: "Agent",
      contract: { agent_task: {
        task_key: "screen",
        task_version: "1",
        identity: { mode: "service", principal_key: "disabled-service" },
        input: {}, output_variable: "result", execution_mode: "async",
      } },
    }] satisfies NonNullable<RuntimeWorkflow["graph"]>["nodes"];
    const issues = validateWorkflowAgentTaskDesign(nodes, {
      objects: [{ key: "candidate", name: "Candidate", fields: [] }],
      actions: [],
      agents: [{ key: "hr", enabled: false }],
      agent_tasks: [{ contract_version: "v1", key: "screen", version: "1", agent_key: "hr", allowed_objects: ["missing"], allowed_actions: ["candidate.reject"], allowed_outcomes: ["success"], side_effect_mode: "proposal_only", enabled: true }],
      agent_service_principals: [{ key: "disabled-service", user_id: "u", role_key: "role", enabled: false, rotation_version: 1 }],
    });
    expect(issues.map((issue) => issue.code)).toEqual(expect.arrayContaining([
      "workflow.designer.agentValidation.agentUnavailable",
      "workflow.designer.agentValidation.objectUnavailable",
      "workflow.designer.agentValidation.actionUnavailable",
      "workflow.designer.agentValidation.servicePrincipalUnavailable",
      "workflow.designer.agentValidation.serviceIdentityRisk",
      "workflow.designer.agentValidation.sideEffectRisk",
    ]));
  });

  it("is stable after normalization so a read-only version stays clean", () => {
    const first = normalizePublishedWorkflow(publishedWorkflow);
    const second = normalizePublishedWorkflow(first);

    expect(second).toEqual(first);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
  });

  it("lays out every domain node with finite left-to-right positions", () => {
    const canvas = workflowCanvasFromDefinition(publishedWorkflow);
    const positioned = layoutWorkflowGraph(canvas.nodes, canvas.edges);

    expect(positioned).toHaveLength(canvas.nodes.length);
    expect(
      positioned.every(
        (node) =>
          Number.isFinite(node.position.x) && Number.isFinite(node.position.y),
      ),
    ).toBe(true);
    expect(positioned[0].position.x).toBeLessThan(
      positioned[positioned.length - 1].position.x,
    );
  });

  it("keeps approved and rejected branches visually distinguishable", () => {
    const approved = workflowCanvasEdge({
      id: "approved",
      source: "condition",
      target: "approval",
      data: { branch: "approved" },
    });
    const rejected = workflowCanvasEdge({
      id: "rejected",
      source: "condition",
      target: "end",
      data: { branch: "rejected" },
    });

    expect(approved.label).toBe("approved");
    expect(rejected.label).toBe("rejected");
    expect(approved.style?.stroke).not.toBe(rejected.style?.stroke);
    expect(approved.markerEnd).not.toEqual(rejected.markerEnd);
  });
});
