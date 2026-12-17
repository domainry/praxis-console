import { Badge, Button, Input, Separator } from "./ui";
import { GitBranch, Trash2 } from "lucide-react";
import type {
  RuntimeObjectField,
  RuntimeObjectSchema,
  RuntimeSchema,
} from "./api";
import type { OrgUser, Role } from "./api";
import { useI18n } from "./i18n";
import { WorkflowApprovalProperties } from "./workflow-approval-properties";
import { WorkflowBusinessActionProperties } from "./workflow-business-action-properties";
import { WorkflowConditionProperties } from "./workflow-condition-properties";
import {
  WorkflowDesignerField,
  WORKFLOW_NODE_ICONS,
  type WorkflowCanvasNode,
} from "./workflow-designer-canvas";
import { WorkflowNotificationProperties } from "./workflow-notification-properties";
import { WorkflowTriggerProperties } from "./workflow-trigger-properties";
import type { WorkflowAuthoringOptions } from "./workflow-authoring-options";
import { WorkflowAgentTaskProperties } from "./workflow-agent-task-properties";

type WorkflowActionOption = NonNullable<RuntimeSchema["actions"]>[number];

export function WorkflowNodePropertiesPanel({
  selected,
  advanced,
  objects,
  fields,
  actions,
  agentTasks,
  servicePrincipals,
  objectKey,
  users,
  roles,
  authoring,
  onChange,
  onDelete,
}: {
  selected?: WorkflowCanvasNode;
  advanced: boolean;
  objects: RuntimeObjectSchema[];
  fields: RuntimeObjectField[];
  actions: WorkflowActionOption[];
  agentTasks: NonNullable<RuntimeSchema["agent_tasks"]>;
  servicePrincipals: NonNullable<RuntimeSchema["agent_service_principals"]>;
  objectKey: string;
  users: OrgUser[];
  roles: Role[];
  authoring: WorkflowAuthoringOptions;
  onChange: (patch: Record<string, unknown>) => void;
  onDelete: () => void;
}) {
  const { t } = useI18n();
  const SelectedIcon = selected
    ? WORKFLOW_NODE_ICONS[selected.data.kind]
    : GitBranch;
  return (
    <aside className="flex min-h-0 flex-col border-l bg-background">
      <div className="flex items-start justify-between gap-3 border-b p-4">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex size-8 items-center justify-center rounded-md border bg-muted/40 text-primary">
            <SelectedIcon className="size-4" />
          </span>
          <div>
            <p className="text-sm font-bold">
              {t("workflow.designer.properties")}
            </p>
            <p className="text-xs text-muted-foreground">
              {selected
                ? t(`workflow.designer.node.${selected.data.kind}`)
                : t("workflow.designer.selectNode")}
            </p>
          </div>
        </div>
        <Button
          size="icon"
          variant="outline"
          aria-label={t("common.delete")}
          disabled={!selected || selected.data.kind === "trigger"}
          onClick={onDelete}
        >
          <Trash2 />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {selected ? (
          <div className="space-y-4">
            <WorkflowDesignerField label={t("workflow.designer.nodeName")}>
              <Input
                value={String(selected.data.config.name || "")}
                onChange={(event) => onChange({ name: event.target.value })}
              />
            </WorkflowDesignerField>
            <Badge variant="secondary" className="gap-1.5">
              <SelectedIcon className="size-3.5" />
              {t(`workflow.designer.node.${selected.data.kind}`)}
            </Badge>
            <Separator />
            {selected.data.kind === "trigger" ? (
              <WorkflowTriggerProperties
                config={selected.data.config}
                objects={objects}
                fields={fields}
                onChange={onChange}
              />
            ) : null}
            {selected.data.kind === "condition" ? (
              <WorkflowConditionProperties
                config={selected.data.config}
                fields={fields}
                onChange={onChange}
              />
            ) : null}
            {selected.data.kind === "approval" ? (
              <WorkflowApprovalProperties
                advanced={advanced}
                config={selected.data.config}
                fields={fields}
                users={users}
                roles={roles}
                actions={actions}
                authoring={authoring}
                onChange={onChange}
              />
            ) : null}
            {selected.data.kind === "cc" ? (
              <WorkflowNotificationProperties
                advanced={advanced}
                config={selected.data.config}
                fields={fields}
                users={users}
                roles={roles}
                resolverTypes={authoring.resolverTypes}
                actions={actions}
                onChange={onChange}
              />
            ) : null}
            {selected.data.kind === "action" ? (
              <WorkflowBusinessActionProperties
                advanced={advanced}
                config={selected.data.config}
                objectKey={objectKey}
                actions={actions}
                errorPolicies={authoring.actionErrorPolicies}
                onChange={onChange}
              />
            ) : null}
            {selected.data.kind === "agent_task" ? (
              <WorkflowAgentTaskProperties
                config={selected.data.config}
                tasks={agentTasks}
                servicePrincipals={servicePrincipals}
                onChange={onChange}
              />
            ) : null}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t("workflow.designer.selectNode")}
          </p>
        )}
      </div>
    </aside>
  );
}
