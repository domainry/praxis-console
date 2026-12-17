import {
  Input,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui";
import type { RuntimeObjectField, RuntimeSchema } from "./api";
import type { OrgUser, Role } from "./api";
import { useI18n } from "./i18n";
import { WorkflowAssigneeFields } from "./workflow-assignee-fields";
import { WorkflowDesignerField } from "./workflow-designer-canvas";
import type { WorkflowAuthoringOptions } from "./workflow-authoring-options";

type WorkflowActionOption = NonNullable<RuntimeSchema["actions"]>[number];

export function WorkflowApprovalProperties({
  advanced,
  config,
  fields,
  users,
  roles,
  actions,
  authoring,
  onChange,
}: {
  advanced: boolean;
  config: Record<string, unknown>;
  fields: RuntimeObjectField[];
  users: OrgUser[];
  roles: Role[];
  actions: WorkflowActionOption[];
  authoring: WorkflowAuthoringOptions;
  onChange: (patch: Record<string, unknown>) => void;
}) {
  const { t } = useI18n();
  return (
    <>
      <WorkflowDesignerField label={t("workflow.designer.approvalMode")}>
        <Select
          value={String(
            config.mode ||
              (authoring.approvalModes.includes("any")
                ? "any"
                : (authoring.approvalModes[0] ?? "")),
          )}
          onValueChange={(mode) => onChange({ mode })}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {authoring.approvalModes.map((mode) => (
                <SelectItem key={mode} value={mode}>
                  {mode === "all"
                    ? t("workflow.designer.mode.all")
                    : mode === "any"
                      ? t("workflow.designer.mode.any")
                      : mode === "sequential"
                        ? t("workflow.designer.mode.sequential")
                        : mode}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </WorkflowDesignerField>
      <WorkflowAssigneeFields
        advanced={advanced}
        config={config}
        fields={fields}
        users={users}
        roles={roles}
        resolverTypes={authoring.resolverTypes}
        onChange={onChange}
      />
      <WorkflowDesignerField label={t("workflow.designer.approvalDueHours")}>
        <Input
          type="number"
          min={0}
          step="any"
          value={Number(config.due_seconds || 0) / 3600}
          onChange={(event) =>
            onChange({
              due_seconds: Math.round(Number(event.target.value) * 3600),
            })
          }
        />
      </WorkflowDesignerField>
      {advanced ? (
        <WorkflowApprovalAdvancedProperties
          config={config}
          roles={roles}
          actions={actions}
          authoring={authoring}
          onChange={onChange}
        />
      ) : null}
    </>
  );
}

function WorkflowApprovalAdvancedProperties({
  config,
  roles,
  actions,
  authoring,
  onChange,
}: {
  config: Record<string, unknown>;
  roles: Role[];
  actions: WorkflowActionOption[];
  authoring: WorkflowAuthoringOptions;
  onChange: (patch: Record<string, unknown>) => void;
}) {
  const { t } = useI18n();
  return (
    <>
      <WorkflowDesignerField label={t("workflow.designer.resolverMode")}>
        <Select
          value={String(
            config.resolver_mode ||
              authoring.defaultValue(
                "workflow.node.approval",
                "resolver_mode",
                authoring.resolverModes[0] ?? "",
              ),
          )}
          onValueChange={(resolver_mode) => onChange({ resolver_mode })}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {authoring.resolverModes.map((mode) => (
                <SelectItem key={mode} value={mode}>
                  {mode}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </WorkflowDesignerField>
      <WorkflowDesignerField label={t("workflow.designer.emptyAssigneePolicy")}>
        <Select
          value={String(
            config.empty_assignee_policy ||
              authoring.defaultValue(
                "workflow.node.approval",
                "empty_assignee_policy",
                authoring.emptyAssigneePolicies[0] ?? "",
              ),
          )}
          onValueChange={(empty_assignee_policy) =>
            onChange({ empty_assignee_policy })
          }
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {authoring.emptyAssigneePolicies.map((policy) => (
                <SelectItem key={policy} value={policy}>
                  {policy === "fail"
                    ? t("workflow.designer.emptyPolicy.fail")
                    : policy === "skip"
                      ? t("workflow.designer.emptyPolicy.skip")
                      : policy === "admin"
                        ? t("workflow.designer.emptyPolicy.admin")
                        : policy}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </WorkflowDesignerField>
      {actions.length > 0 && (
        <WorkflowDesignerField label={t("workflow.designer.reminderAction")}>
          <Select
            value={String(config.reminder_action_key || "")}
            onValueChange={(reminder_action_key) =>
              onChange({ reminder_action_key })
            }
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {actions.map((action) => (
                  <SelectItem key={action.key} value={action.key}>
                    {action.label || action.key}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </WorkflowDesignerField>
      )}
      <WorkflowDesignerField label={t("workflow.designer.escalationHours")}>
        <Input
          type="number"
          min={0}
          step="any"
          value={Number(config.escalation_seconds || 0) / 3600}
          onChange={(event) =>
            onChange({
              escalation_seconds: Math.round(Number(event.target.value) * 3600),
            })
          }
        />
      </WorkflowDesignerField>
      <WorkflowDesignerField label={t("workflow.designer.escalationRole")}>
        <Select
          value={String(config.escalation_role_key || "")}
          onValueChange={(escalation_role_key) =>
            onChange({
              escalation_role_key:
                escalation_role_key === "__clear" ? "" : escalation_role_key,
            })
          }
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectItem value="__clear">不升级</SelectItem>
              {roles.map((role) => (
                <SelectItem key={role.id} value={role.code}>
                  {role.name || role.code}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </WorkflowDesignerField>
    </>
  );
}
