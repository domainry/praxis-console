import {
  Input,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui";
import type { RuntimeSchema } from "./api";
import { useI18n } from "./i18n";
import { WorkflowDesignerField } from "./workflow-designer-canvas";

type WorkflowActionOption = NonNullable<RuntimeSchema["actions"]>[number];

export function WorkflowBusinessActionProperties({
  advanced,
  config,
  objectKey,
  actions,
  errorPolicies,
  onChange,
}: {
  advanced: boolean;
  config: Record<string, unknown>;
  objectKey: string;
  actions: WorkflowActionOption[];
  errorPolicies: string[];
  onChange: (patch: Record<string, unknown>) => void;
}) {
  const { t } = useI18n();
  return (
    <>
      <WorkflowDesignerField label={t("workflow.designer.businessAction")}>
        <Select
          value={String(config.action_key || "")}
          onValueChange={(action_key) =>
            onChange({ action_key, object_key: objectKey })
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
      {advanced ? (
        <>
          <WorkflowDesignerField label={t("workflow.designer.actionInput")}>
            <Input
              value={String(config.input_json || "{}")}
              onChange={(event) => onChange({ input_json: event.target.value })}
            />
          </WorkflowDesignerField>
          <WorkflowDesignerField label={t("workflow.designer.outputVariable")}>
            <Input
              value={String(config.output_variable || "")}
              onChange={(event) =>
                onChange({ output_variable: event.target.value })
              }
            />
          </WorkflowDesignerField>
          <WorkflowDesignerField label={t("workflow.designer.timeoutSeconds")}>
            <Input
              type="number"
              min={0}
              value={Number(config.timeout_seconds || 0)}
              onChange={(event) =>
                onChange({ timeout_seconds: Number(event.target.value) })
              }
            />
          </WorkflowDesignerField>
          <WorkflowDesignerField label={t("workflow.designer.retryAttempts")}>
            <Input
              type="number"
              min={1}
              value={Number(config.retry_max_attempts || 1)}
              onChange={(event) =>
                onChange({ retry_max_attempts: Number(event.target.value) })
              }
            />
          </WorkflowDesignerField>
          <WorkflowDesignerField
            label={t("workflow.designer.actionErrorPolicy")}
          >
            <Select
              value={String(config.on_error || (errorPolicies.includes("fail") ? "fail" : errorPolicies[0] ?? ""))}
              onValueChange={(on_error) => onChange({ on_error })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {errorPolicies.map((policy) => <SelectItem key={policy} value={policy}>{policy === "fail" ? t("workflow.designer.errorPolicy.fail") : policy === "continue" ? t("workflow.designer.errorPolicy.continue") : policy === "error_branch" ? t("workflow.designer.errorPolicy.branch") : policy}</SelectItem>)}
                </SelectGroup>
              </SelectContent>
            </Select>
          </WorkflowDesignerField>
        </>
      ) : null}
    </>
  );
}
