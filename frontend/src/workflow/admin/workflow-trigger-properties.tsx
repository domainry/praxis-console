import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui";
import type { RuntimeObjectField, RuntimeObjectSchema } from "./api";
import { useI18n } from "./i18n";
import { WorkflowDesignerField } from "./workflow-designer-canvas";

export function WorkflowTriggerProperties({
  config,
  objects,
  fields,
  onChange,
}: {
  config: Record<string, unknown>;
  objects: RuntimeObjectSchema[];
  fields: RuntimeObjectField[];
  onChange: (patch: Record<string, unknown>) => void;
}) {
  const { t } = useI18n();
  return (
    <>
      <WorkflowDesignerField label={t("workflow.designer.triggerType")}>
        <Select
          value={String(config.type || "manual")}
          onValueChange={(type) =>
            onChange({ type, object_key: "", field_key: "", event: "" })
          }
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectItem value="record_created">
                {t("workflow.designer.trigger.recordCreated")}
              </SelectItem>
              <SelectItem value="manual">
                {t("workflow.designer.trigger.manual")}
              </SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>
      </WorkflowDesignerField>
      {config.type === "record_created" && (
        <WorkflowDesignerField label={t("workflow.designer.object")}>
          <Select
            value={String(config.object_key || "")}
            onValueChange={(object_key) => onChange({ object_key })}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {objects.map((object) => (
                  <SelectItem key={object.key} value={object.key}>
                    {object.name || object.key}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </WorkflowDesignerField>
      )}
      {config.type === "field_changed" ? (
        <WorkflowDesignerField label={t("workflow.designer.field")}>
          <Select
            value={String(config.field_key || config.field || "")}
            onValueChange={(field_key) => onChange({ field_key })}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {fields.map((field) => (
                  <SelectItem key={field.key} value={field.key}>
                    {field.label || field.name || field.key}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </WorkflowDesignerField>
      ) : null}
    </>
  );
}
