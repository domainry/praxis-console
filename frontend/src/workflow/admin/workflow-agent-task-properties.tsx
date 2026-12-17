import {
  Input,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui";
import type {
  RuntimeAgentServicePrincipal,
  RuntimeAgentTaskDefinition,
} from "./api";
import { useI18n } from "./i18n";
import { WorkflowDesignerField } from "./workflow-designer-canvas";

export function WorkflowAgentTaskProperties({
  config,
  tasks,
  servicePrincipals,
  onChange,
}: {
  config: Record<string, unknown>;
  tasks: RuntimeAgentTaskDefinition[];
  servicePrincipals: RuntimeAgentServicePrincipal[];
  onChange: (patch: Record<string, unknown>) => void;
}) {
  const { t } = useI18n();
  const identityMode = String(config.identity_mode || "inherit");
  const selectedTask = tasks.find((task) => task.key === config.task_key);
  return (
    <>
      <WorkflowDesignerField label={t("workflow.designer.agentTask") }>
        <Select
          value={String(config.task_key || "")}
          onValueChange={(task_key) => {
            const task = tasks.find((candidate) => candidate.key === task_key);
            onChange({ task_key, task_version: task?.version ?? "" });
          }}
        >
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent><SelectGroup>
            {tasks.filter((task) => task.enabled).map((task) => (
              <SelectItem key={`${task.key}:${task.version}`} value={task.key}>
                {task.name || task.key} · v{task.version}
              </SelectItem>
            ))}
          </SelectGroup></SelectContent>
        </Select>
      </WorkflowDesignerField>
      {selectedTask ? (
        <p className="rounded-md border bg-muted/30 p-2 text-xs text-muted-foreground">
          {t("workflow.designer.agentTaskScope", {
            agent: selectedTask.agent_key,
            mode: selectedTask.side_effect_mode,
          })}
        </p>
      ) : null}
      <WorkflowDesignerField label={t("workflow.designer.identityMode") }>
        <Select value={identityMode} onValueChange={(identity_mode) => onChange({ identity_mode, principal_key: "" })}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent><SelectGroup>
            <SelectItem value="inherit">{t("workflow.designer.identity.inherit")}</SelectItem>
            <SelectItem value="service">{t("workflow.designer.identity.service")}</SelectItem>
          </SelectGroup></SelectContent>
        </Select>
      </WorkflowDesignerField>
      {identityMode === "service" ? (
        <WorkflowDesignerField label={t("workflow.designer.servicePrincipal") }>
          <Select value={String(config.principal_key || "")} onValueChange={(principal_key) => onChange({ principal_key })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent><SelectGroup>
              {servicePrincipals.filter((principal) => principal.enabled).map((principal) => (
                <SelectItem key={principal.key} value={principal.key}>{principal.key} · {principal.role_key}</SelectItem>
              ))}
            </SelectGroup></SelectContent>
          </Select>
        </WorkflowDesignerField>
      ) : null}
      <WorkflowDesignerField label={t("workflow.designer.agentTaskInput") }>
        <Input value={String(config.input_json || "{}") } onChange={(event) => onChange({ input_json: event.target.value })} />
      </WorkflowDesignerField>
      <WorkflowDesignerField label={t("workflow.designer.outputVariable") }>
        <Input value={String(config.output_variable || "") } onChange={(event) => onChange({ output_variable: event.target.value })} />
      </WorkflowDesignerField>
      <WorkflowDesignerField label={t("workflow.designer.timeoutSeconds") }>
        <Input type="number" min={1} value={Number(config.timeout_seconds || 0)} onChange={(event) => onChange({ timeout_seconds: Number(event.target.value) })} />
      </WorkflowDesignerField>
      <WorkflowDesignerField label={t("workflow.designer.retryAttempts") }>
        <Input type="number" min={1} value={Number(config.retry_max_attempts || 1)} onChange={(event) => onChange({ retry_max_attempts: Number(event.target.value) })} />
      </WorkflowDesignerField>
      <WorkflowDesignerField label={t("workflow.designer.retryDelaySeconds") }>
        <Input type="number" min={0} value={Number(config.retry_delay_seconds || 0)} onChange={(event) => onChange({ retry_delay_seconds: Number(event.target.value) })} />
      </WorkflowDesignerField>
      <WorkflowDesignerField label={t("workflow.designer.actionErrorPolicy") }>
        <Select value={String(config.on_error || "fail")} onValueChange={(on_error) => onChange({ on_error })}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent><SelectGroup>
            <SelectItem value="fail">{t("workflow.designer.errorPolicy.fail")}</SelectItem>
            <SelectItem value="continue">{t("workflow.designer.errorPolicy.continue")}</SelectItem>
            <SelectItem value="error_branch">{t("workflow.designer.errorPolicy.branch")}</SelectItem>
          </SelectGroup></SelectContent>
        </Select>
      </WorkflowDesignerField>
    </>
  );
}
