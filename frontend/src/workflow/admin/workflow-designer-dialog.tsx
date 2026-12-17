import { useMemo, useRef, useState } from "react";
import {
  addEdge,
  useEdgesState,
  useNodesState,
  type Edge,
  type ReactFlowInstance,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Dialog, DialogContent } from "./ui";
import { OperationEvidenceDialog } from "./operation-evidence-dialog";
import type { RuntimeWorkflow } from "./api";
import { useI18n } from "./i18n";
import { cn } from "@/lib/utils";
import {
  layoutWorkflowGraph,
  workflowCanvasEdge,
  workflowNodeLabel,
  WorkflowDesignerCanvas,
  type WorkflowCanvasNode,
  type WorkflowNodeType,
} from "./workflow-designer-canvas";
import {
  workflowCanvasFromDefinition,
  workflowDefinitionFromCanvas,
  type WorkflowDesignerDialogProps,
} from "./workflow-designer-contract";
import { WorkflowDesignerActions } from "./workflow-designer-actions";
import { WorkflowDesignerHeader } from "./workflow-designer-header";
import { WorkflowDesignerSidebar } from "./workflow-designer-sidebar";
import { WorkflowNodePropertiesPanel } from "./workflow-node-properties-panel";
import { useWorkflowDesignerSession } from "./use-workflow-designer-session";
import { WorkflowAuthoringOptions } from "./workflow-authoring-options";
import { DEVELOPED_WORKFLOW_NODE_TYPES } from "./workflow-node-toolbox";
import {
  workflowValidationIssue,
  workflowValidationNodeID,
} from "./workflow-validation-focus";
import { validateWorkflowAgentTaskDesign } from "./workflow-agent-task-validation";

const DEVELOPED_WORKFLOW_RESOLVER_TYPES = [
  "initiator_manager",
  "manager",
  "manager_of",
  "record_field",
  "role",
  "users",
] as const;
type WorkflowSubmitKind = "save" | "simulate" | "saveAndEnable";

export function WorkflowDesignerDialog({
  workflow,
  initialWorkflow,
  schema,
  users,
  roles,
  authoringContract,
  allowAdvanced = false,
  readOnly = false,
  versionLabel,
  versionOptions,
  selectedVersionID,
  onVersionChange,
  saving,
  canEnable = false,
  onClose,
  onSave,
  onSaveAndEnable,
  onSimulate,
}: WorkflowDesignerDialogProps) {
  const { t } = useI18n();
  const source = workflow ?? initialWorkflow;
  const authoring = useMemo(
    () => new WorkflowAuthoringOptions(authoringContract),
    [authoringContract],
  );
  const compatibilityGaps = authoring.compatibilityGaps(
    DEVELOPED_WORKFLOW_NODE_TYPES,
    DEVELOPED_WORKFLOW_RESOLVER_TYPES,
  );
  const nodeTypes = authoring.nodeTypes.filter(
    (type): type is WorkflowNodeType =>
      DEVELOPED_WORKFLOW_NODE_TYPES.includes(type as WorkflowNodeType),
  );
  const initial = useMemo(() => workflowCanvasFromDefinition(source), [source]);
  const [nodes, setNodes, onNodesChange] = useNodesState<WorkflowCanvasNode>(
    initial.nodes,
  );
  const [edges, setEdges, onEdgesChange] = useEdgesState(initial.edges);
  const session = useWorkflowDesignerSession({
    initialSelectedNodeID: initial.nodes[0]?.id ?? "",
    readOnly,
    onClose,
  });
  const {
    selectedNodeID: selectedID,
    setSelectedNodeID: setSelectedID,
    advancedMode: advanced,
    setAdvancedMode: setAdvanced,
    validationError: error,
    setValidationError: setError,
  } = session;
  const [key, setKey] = useState(source?.key ?? `workflow_${Date.now()}`);
  const [name, setName] = useState(
    source?.name ?? t("workflow.designer.untitled"),
  );
  const [enabled, setEnabled] = useState(source?.enabled ?? true);
  const [pendingSubmit, setPendingSubmit] = useState<{
    kind: WorkflowSubmitKind;
    workflow: RuntimeWorkflow;
  } | null>(null);
  const flowInstance = useRef<ReactFlowInstance<
    WorkflowCanvasNode,
    Edge
  > | null>(null);
  const selected = nodes.find((node) => node.id === selectedID);

  const updateSelected = (patch: Record<string, unknown>) => {
    setNodes((current) =>
      current.map((node) => {
        if (node.id !== selectedID) return node;
        const config = { ...node.data.config, ...patch };
        return {
          ...node,
          data: {
            ...node.data,
            config,
            label: workflowNodeLabel(
              node.data.kind,
              String(config.name || node.data.kind),
              config,
            ),
          },
        };
      }),
    );
  };
  const addNode = (kind: WorkflowNodeType) => {
    const id = `${kind}_${Date.now()}`;
    const config: Record<string, unknown> = {
      name:
        t(`workflow.designer.node.${kind}`) +
        (nodes.some((n) => n.data.kind === kind)
          ? " " + (nodes.filter((n) => n.data.kind === kind).length + 1)
          : ""),
    };
    if (kind === "condition")
      Object.assign(config, { type: "field_equals", field: "value", value: 0 });
    if (kind === "approval")
      Object.assign(config, {
        mode: authoring.approvalModes.includes("any")
          ? "any"
          : authoring.approvalModes[0],
        resolver_mode: authoring.defaultValue(
          "workflow.node.approval",
          "resolver_mode",
          authoring.resolverModes[0] ?? "",
        ),
        empty_assignee_policy: authoring.defaultValue(
          "workflow.node.approval",
          "empty_assignee_policy",
          authoring.emptyAssigneePolicies[0] ?? "",
        ),
        resolvers: [
          {
            type: "initiator_manager",
            priority: 1,
            user_ids: [],
            role_key: "",
            field: "",
            user_field: "employee_user",
          },
        ],
      });
    if (kind === "cc")
      Object.assign(config, {
        resolvers: [
          {
            type: "initiator_manager",
            priority: 1,
            user_ids: [],
            role_key: "",
            field: "employee_user",
            user_field: "",
          },
        ],
      });
    if (kind === "trigger" && nodes.some((n) => n.data.kind === "trigger")) {
      setSelectedID(nodes.find((n) => n.data.kind === "trigger")!.id);
      return;
    }
    if (kind === "trigger") Object.assign(config, { type: "manual" });
    if (kind === "agent_task")
      Object.assign(config, {
        task_key: "",
        task_version: "",
        identity_mode: "inherit",
        principal_key: "",
        input_json: "{}",
        output_variable: "agent_result",
        execution_mode: "async",
        timeout_seconds: 120,
        retry_max_attempts: 3,
        retry_delay_seconds: 0,
        on_error: "error_branch",
      });
    setNodes((current) => [
      ...current,
      {
        id,
        type: "workflowNode",
        position: { x: 160 + current.length * 36, y: 80 + current.length * 48 },
        data: {
          label: workflowNodeLabel(kind, String(config.name), config),
          kind,
          config,
        },
      },
    ]);
    setSelectedID(id);
  };
  const removeSelected = () => {
    if (!selected || selected.data.kind === "trigger") return;
    setNodes((current) => current.filter((node) => node.id !== selected.id));
    setEdges((current) =>
      current.filter(
        (edge) => edge.source !== selected.id && edge.target !== selected.id,
      ),
    );
    setSelectedID("trigger");
  };
  const loadLeaveExample = () => {
    if (!workflow) setKey("leave_request_approval");
    setName(t("workflow.designer.example.name"));
    const exampleNodes: WorkflowCanvasNode[] = [
      {
        id: "leave_trigger",
        position: { x: 30, y: 150 },
        data: {
          label: workflowNodeLabel(
            "trigger",
            t("workflow.designer.example.trigger"),
          ),
          kind: "trigger",
          config: {
            name: t("workflow.designer.example.trigger"),
            type: "field_changed",
            field_key: "status",
            object_key: "leave_request",
          },
        },
      },
      {
        id: "submitted_condition",
        position: { x: 260, y: 150 },
        data: {
          label: workflowNodeLabel(
            "condition",
            t("workflow.designer.example.condition"),
          ),
          kind: "condition",
          config: {
            name: t("workflow.designer.example.condition"),
            type: "field_equals",
            field: "status",
            value: "submitted",
          },
        },
      },
      {
        id: "manager_approval",
        position: { x: 500, y: 150 },
        data: {
          label: workflowNodeLabel(
            "approval",
            t("workflow.designer.example.approval"),
          ),
          kind: "approval",
          config: {
            name: t("workflow.designer.example.approval"),
            mode: "any",
            resolver_mode: "first_match",
            resolvers: [
              {
                type: "manager_of",
                priority: 1,
                user_ids: [],
                role_key: "",
                field: "",
                user_field: "employee_user",
              },
            ],
            empty_assignee_policy: "fail",
          },
        },
      },
      {
        id: "approve_leave",
        position: { x: 760, y: 90 },
        data: {
          label: workflowNodeLabel(
            "action",
            t("workflow.designer.example.approveAction"),
          ),
          kind: "action",
          config: {
            name: t("workflow.designer.example.approveAction"),
            object_key: "leave_request",
            action_key: "leave_request.approve",
            on_error: "fail",
          },
        },
      },
      {
        id: "reject_leave",
        position: { x: 760, y: 230 },
        data: {
          label: workflowNodeLabel(
            "action",
            t("workflow.designer.example.rejectAction"),
          ),
          kind: "action",
          config: {
            name: t("workflow.designer.example.rejectAction"),
            object_key: "leave_request",
            action_key: "leave_request.reject",
            on_error: "fail",
          },
        },
      },
      {
        id: "result_notice",
        position: { x: 1020, y: 150 },
        data: {
          label: workflowNodeLabel("cc", t("workflow.designer.example.cc")),
          kind: "cc",
          config: {
            name: t("workflow.designer.example.cc"),
            notification_action_key: "leave_request.notify_result",
            resolvers: [
              {
                type: "initiator_manager",
                priority: 1,
                user_ids: [],
                role_key: "",
                field: "employee_user",
                user_field: "",
              },
            ],
          },
        },
      },
    ];
    const exampleEdges = [
      {
        id: "leave-trigger-condition",
        source: "leave_trigger",
        target: "submitted_condition",
      },
      {
        id: "leave-condition-approval",
        source: "submitted_condition",
        target: "manager_approval",
        label: "true",
        data: { branch: "true" },
      },
      {
        id: "leave-approval-approved",
        source: "manager_approval",
        target: "approve_leave",
        label: "approved",
        data: { branch: "approved" },
      },
      {
        id: "leave-approval-rejected",
        source: "manager_approval",
        target: "reject_leave",
        label: "rejected",
        data: { branch: "rejected" },
      },
      {
        id: "leave-approved-notice",
        source: "approve_leave",
        target: "result_notice",
      },
      {
        id: "leave-rejected-notice",
        source: "reject_leave",
        target: "result_notice",
      },
    ].map(workflowCanvasEdge);
    setNodes(layoutWorkflowGraph(exampleNodes, exampleEdges));
    setEdges(exampleEdges);
    setSelectedID("manager_approval");
    window.requestAnimationFrame(
      () =>
        void flowInstance.current?.fitView({ padding: 0.18, duration: 240 }),
    );
  };

  const organizeCanvas = () => {
    setNodes((current) => layoutWorkflowGraph(current, edges));
    window.requestAnimationFrame(
      () =>
        void flowInstance.current?.fitView({ padding: 0.18, duration: 240 }),
    );
  };
  const serialize = (): RuntimeWorkflow => {
    return workflowDefinitionFromCanvas({
      nodes,
      edges,
      key,
      name,
      enabled,
      source,
    });
  };
  const designIssues = validateWorkflowAgentTaskDesign(
    serialize().graph?.nodes ?? [],
    schema,
  );
  const agentDependencies = Array.from(
    new Set(
      (serialize().graph?.nodes ?? []).flatMap((node) => {
        const contract = node.contract?.agent_task;
        if (!contract) return [];
        const task = (schema.agent_tasks ?? []).find(
          (candidate) => candidate.key === contract.task_key,
        );
        return [
          `task:${contract.task_key}@${contract.task_version}`,
          task ? `agent:${task.agent_key}` : "",
          ...(task?.allowed_objects ?? []).map((key) => `object:${key}`),
          ...(task?.allowed_actions ?? []).map((key) => `action:${key}`),
        ].filter(Boolean);
      }),
    ),
  );
  const currentSnapshot = JSON.stringify(serialize());
  const hasUnsavedChanges = session.hasUnsavedChanges(currentSnapshot);
  const requestSubmit = (kind: WorkflowSubmitKind) => {
    setError("");
    if (compatibilityGaps.length)
      return setError(
        t("workflow.designer.compatibilityGapDescription", {
          capabilities: compatibilityGaps.join(", "),
        }),
      );
    if (designIssues.some((issue) => issue.severity === "error"))
      return setError(t("workflow.designer.agentValidation.blocked"));
    if (!key.trim() || !name.trim())
      return setError(t("workflow.designer.required"));
    setPendingSubmit({ kind, workflow: serialize() });
  };
  const submit = async (reason: string) => {
    if (!pendingSubmit) return;
    try {
      if (pendingSubmit.kind === "save") {
        await onSave(pendingSubmit.workflow, reason);
      } else if (pendingSubmit.kind === "saveAndEnable" && onSaveAndEnable) {
        await onSaveAndEnable(pendingSubmit.workflow, reason);
      } else {
        await onSimulate?.(pendingSubmit.workflow, reason);
      }
      setPendingSubmit(null);
    } catch (cause) {
      const issue = workflowValidationIssue(cause);
      const targetNodeID = issue
        ? workflowValidationNodeID(issue, nodes, edges)
        : undefined;
      if (targetNodeID) {
        setSelectedID(targetNodeID);
        window.requestAnimationFrame(() =>
          flowInstance.current?.fitView({
            nodes: [{ id: targetNodeID }],
            padding: 0.5,
            duration: 240,
          }),
        );
      }
      setError(
        cause instanceof Error
          ? cause.message
          : t("dataTable.errorDescription"),
      );
      setPendingSubmit(null);
    }
  };
  const workflowObjectKey = String(
    selected?.data.config.object_key ||
      nodes.find((node) => node.data.kind === "trigger")?.data.config
        .object_key ||
      "",
  );
  const workflowObject = schema.objects?.find(
    (object) => object.key === workflowObjectKey,
  );
  const workflowFields = [
    ...(workflowObject?.fields ?? [
      { key: "value", name: "申请数值", type: "number", label: "申请数值" },
      { key: "employee_user", name: "申请人", label: "申请人", type: "user" },
    ]),
    ...["申请标题", "申请说明"].map((name, i) => ({
      key: i ? "reason" : "title",
      name,
      label: name,
      type: "text",
    })),
  ];
  const workflowActions = (schema.actions ?? []).filter(
    (action) => !workflowObjectKey || action.object_key === workflowObjectKey,
  );

  return (
    <>
      <Dialog
        open
        onOpenChange={(open) =>
          !open ? session.requestClose(currentSnapshot) : null
        }
      >
        <DialogContent className="flex h-[92vh] w-[min(96vw,1440px)] max-w-none gap-0 overflow-hidden p-0 sm:max-w-[min(96vw,1440px)]">
          <div className="flex min-h-0 w-full flex-col">
            <WorkflowDesignerHeader
              hasUnsavedChanges={hasUnsavedChanges}
              readOnly={readOnly}
              versionLabel={versionLabel}
              versionOptions={versionOptions}
              selectedVersionID={selectedVersionID}
              onVersionChange={onVersionChange}
              enabled={enabled}
            />

            <div
              className={cn(
                "grid min-h-0 flex-1 bg-muted/30 lg:grid-cols-[240px_minmax(0,1fr)_300px]",
                readOnly && "pointer-events-none",
              )}
            >
              <WorkflowDesignerSidebar
                workflowExists={Boolean(workflow)}
                workflowKey={key}
                workflowName={name}
                enabled={enabled}
                advanced={advanced}
                allowAdvanced={allowAdvanced}
                selectedKind={selected?.data.kind}
                onKeyChange={setKey}
                onNameChange={setName}
                onEnabledChange={setEnabled}
                onAdvancedChange={setAdvanced}
                onLoadExample={
                  schema.actions.length ? loadLeaveExample : undefined
                }
                nodeTypes={nodeTypes}
                onAddNode={addNode}
              />

              <WorkflowDesignerCanvas
                nodes={nodes}
                edges={edges}
                onNodesChange={onNodesChange}
                onEdgesChange={onEdgesChange}
                onConnect={(connection) => {
                  const kind = nodes.find((n) => n.id === connection.source)
                    ?.data.kind;
                  const outgoing = edges.filter(
                    (e) => e.source === connection.source,
                  );
                  if (
                    edges.some((e) => e.target === connection.target) ||
                    connection.source === connection.target
                  )
                    return setError(
                      "请先删除目标节点已有的连线。并行分支分别结束。",
                    );
                  if (
                    (kind === "condition" && outgoing.length >= 2) ||
                    (kind === "approval" && outgoing.length >= 1)
                  )
                    return setError(
                      "条件节点有是、否两个出口，审批节点通过后可连接一个后续节点。",
                    );
                  const branch =
                    kind === "condition"
                      ? outgoing.some((e) => e.data?.branch === "true")
                        ? "false"
                        : "true"
                      : kind === "approval"
                        ? "approved"
                        : "";
                  setError("");
                  setEdges((current) =>
                    addEdge(
                      workflowCanvasEdge({
                        ...connection,
                        id: "edge_" + Date.now(),
                        data: { branch },
                      }),
                      current,
                    ),
                  );
                }}
                readOnly={readOnly}
                onSwitchBranch={(source) =>
                  setEdges((current) =>
                    current.map((e) =>
                      e.source === source &&
                      ["true", "false"].includes(String(e.data?.branch))
                        ? workflowCanvasEdge({
                            ...e,
                            data: {
                              branch:
                                e.data?.branch === "true" ? "false" : "true",
                            },
                          })
                        : e,
                    ),
                  )
                }
                onSelectNode={setSelectedID}
                onOrganize={organizeCanvas}
                onAddAction={() => addNode("approval")}
                onFlowReady={(instance) => {
                  flowInstance.current = instance;
                }}
              />

              <WorkflowNodePropertiesPanel
                selected={selected}
                advanced={advanced}
                objects={schema.objects ?? []}
                fields={workflowFields}
                actions={workflowActions}
                agentTasks={schema.agent_tasks ?? []}
                servicePrincipals={schema.agent_service_principals ?? []}
                objectKey={workflowObjectKey}
                users={users}
                roles={roles}
                authoring={authoring}
                onChange={updateSelected}
                onDelete={removeSelected}
              />
            </div>

            {compatibilityGaps.length ? (
              <div
                role="alert"
                data-testid="workflow-authoring-compatibility-gap"
                className="border-t border-amber-500/30 bg-amber-500/10 px-6 py-2 text-sm"
              >
                <span className="font-semibold">
                  {t("workflow.designer.compatibilityGapTitle")}
                </span>
                <span className="ml-2 text-muted-foreground">
                  {t("workflow.designer.compatibilityGapDescription", {
                    capabilities: compatibilityGaps.join(", "),
                  })}
                </span>
              </div>
            ) : null}
            {designIssues.length ? (
              <div
                role="alert"
                data-testid="workflow-agent-task-design-issues"
                className="border-t border-amber-500/30 bg-amber-500/10 px-6 py-2 text-sm"
              >
                <span className="font-semibold">
                  {t("workflow.designer.agentValidation.title")}
                </span>
                <span className="ml-2 text-muted-foreground">
                  {designIssues
                    .map(
                      (issue) =>
                        `${issue.nodeID}: ${t(issue.code as never, issue.params)}`,
                    )
                    .join(" · ")}
                </span>
              </div>
            ) : null}
            {agentDependencies.length ? (
              <div
                data-testid="workflow-agent-task-dependencies"
                className="border-t bg-muted/30 px-6 py-2 text-sm"
              >
                <span className="font-semibold">
                  {t("workflow.designer.agentDependencies")}
                </span>
                <span className="ml-2 font-mono text-xs text-muted-foreground">
                  {agentDependencies.join(" · ")}
                </span>
              </div>
            ) : null}
            <WorkflowDesignerActions
              error={error}
              readOnly={readOnly}
              saving={saving}
              canEnable={canEnable}
              onClose={() => session.requestClose(currentSnapshot)}
              onSimulate={
                onSimulate ? () => requestSubmit("simulate") : undefined
              }
              onSave={() => requestSubmit("save")}
              onSaveAndEnable={() => requestSubmit("saveAndEnable")}
              discardConfirmationOpen={session.discardConfirmationOpen}
              onDiscardConfirmationChange={session.setDiscardConfirmationOpen}
              onConfirmDiscard={session.confirmDiscard}
            />
          </div>
        </DialogContent>
      </Dialog>
      <OperationEvidenceDialog
        open={Boolean(pendingSubmit)}
        title={t(`workflow.governance.${pendingSubmit?.kind ?? "save"}.title`)}
        description={t(
          `workflow.governance.${pendingSubmit?.kind ?? "save"}.description`,
        )}
        reasonLabel={t("workflow.governance.reason")}
        reasonHint={t("workflow.governance.reasonHint")}
        cancelLabel={t("common.cancel")}
        confirmLabel={t(
          `workflow.governance.${pendingSubmit?.kind ?? "save"}.confirm`,
        )}
        pending={saving}
        onOpenChange={(open) => {
          if (!open) setPendingSubmit(null);
        }}
        onConfirm={(reason) => void submit(reason)}
      />
    </>
  );
}
