import {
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

type WorkflowActionOption = NonNullable<RuntimeSchema["actions"]>[number];

export function WorkflowNotificationProperties({
  advanced,
  config,
  fields,
  users,
  roles,
  resolverTypes,
  actions,
  onChange,
}: {
  advanced: boolean;
  config: Record<string, unknown>;
  fields: RuntimeObjectField[];
  users: OrgUser[];
  roles: Role[];
  resolverTypes: string[];
  actions: WorkflowActionOption[];
  onChange: (patch: Record<string, unknown>) => void;
}) {
  const { t } = useI18n();
  return (
    <>
      {advanced && actions.length ? (
        <WorkflowDesignerField
          label={t("workflow.designer.notificationAction")}
        >
          <Select
            value={String(config.notification_action_key || "")}
            onValueChange={(notification_action_key) =>
              onChange({ notification_action_key })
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
      ) : null}
      <WorkflowAssigneeFields
        advanced={advanced}
        config={config}
        fields={fields}
        users={users}
        roles={roles}
        resolverTypes={resolverTypes}
        onChange={onChange}
      />
    </>
  );
}
