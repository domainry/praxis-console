import {
  Input,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui";
import type { RuntimeObjectField } from "./api";
import { useI18n } from "./i18n";
import { WorkflowDesignerField } from "./workflow-designer-canvas";

export function WorkflowConditionProperties({
  config,
  fields,
  onChange,
}: {
  config: Record<string, unknown>;
  fields: RuntimeObjectField[];
  onChange: (patch: Record<string, unknown>) => void;
}) {
  const { t } = useI18n();
  return (
    <>
      <WorkflowDesignerField label={t("workflow.designer.conditionType")}>
        <Select
          value={String(config.type || "field_equals")}
          onValueChange={(type) => onChange({ type,field:config.field||fields[0]?.key||"" })}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectItem value="field_equals">
                {t("workflow.designer.condition.fieldEquals")}
              </SelectItem>
              <SelectItem value="field_changed">
                {t("workflow.designer.condition.fieldChanged")}
              </SelectItem>
              <SelectItem value="always">
                {t("workflow.designer.condition.always")}
              </SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>
      </WorkflowDesignerField>
      {config.type !== "always" ? (
        <WorkflowDesignerField label={t("workflow.designer.field")}>
          <Select
            value={String(config.field || "")}
            onValueChange={(field) => onChange({ field,value:"" })}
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
      {config.type === "field_equals" ? (
        <WorkflowDesignerField label={t("workflow.designer.conditionValue")}>
          <Input
            type={config.field==="value"?"number":"text"} value={String(config.value ?? "")}
            onChange={(event) => onChange({ value: event.target.value })}
          />
        </WorkflowDesignerField>
      ) : null}
    </>
  );
}
