import { useId } from "react";
import { navigatePageTabs } from "../../components/navigatePageTabs";
import { Button, Input, Label, Switch } from "./ui";
import { Sparkles } from "lucide-react";
import { useI18n } from "./i18n";
import { WorkflowDesignerField } from "./workflow-designer-canvas";
import type { WorkflowNodeType } from "./workflow-canvas-node";
import { WorkflowNodePaletteButton } from "./workflow-node-toolbox";

export function WorkflowDesignerSidebar({
  workflowExists,
  workflowKey,
  workflowName,
  enabled,
  advanced,
  allowAdvanced,
  selectedKind,
  nodeTypes,
  onKeyChange,
  onNameChange,
  onEnabledChange,
  onAdvancedChange,
  onLoadExample,
  onAddNode,
}: {
  workflowExists: boolean;
  workflowKey: string;
  workflowName: string;
  enabled: boolean;
  advanced: boolean;
  allowAdvanced: boolean;
  selectedKind?: WorkflowNodeType;
  nodeTypes: WorkflowNodeType[];
  onKeyChange: (value: string) => void;
  onNameChange: (value: string) => void;
  onEnabledChange: (value: boolean) => void;
  onAdvancedChange: (value: boolean) => void;
  onLoadExample?: () => void;
  onAddNode: (kind: WorkflowNodeType) => void;
}) {
  const panel = useId();
  const { t } = useI18n();
  return (
    <aside className="workflow-mode flex min-h-0 flex-col border-r bg-background">
      {allowAdvanced && <div data-praxis-tabs role="tablist" aria-label={t("workflow.designer.title")} onKeyDown={navigatePageTabs}>
        {[false, true].map(value => (
          <button type="button" role="tab" key={String(value)} id={`${panel}-${value}`} aria-controls={panel}
            aria-selected={advanced === value} tabIndex={advanced === value ? 0 : -1}
            onClick={() => onAdvancedChange(value)}>
            {t(value ? "workflow.designer.advancedMode" : "workflow.designer.businessMode")}
          </button>
        ))}
      </div>}
      <div id={panel} role={allowAdvanced ? "tabpanel" : undefined} className="flex min-h-0 flex-1 flex-col"
        aria-labelledby={allowAdvanced ? `${panel}-${advanced}` : undefined}>
      <div className="space-y-4 border-b p-4">
        {advanced ? (
          <WorkflowDesignerField label={t("workflow.designer.key")}>
            <Input
              id="workflow-key"
              className="font-mono"
              value={workflowKey}
              disabled={workflowExists}
              onChange={(event) => onKeyChange(event.target.value)}
            />
          </WorkflowDesignerField>
        ) : null}
        <WorkflowDesignerField label={t("workflow.designer.name")}>
          <Input
            id="workflow-name"
            value={workflowName}
            onChange={(event) => onNameChange(event.target.value)}
          />
        </WorkflowDesignerField>
        <div className="flex items-center justify-between rounded-md border bg-muted/30 px-3 py-2">
          <Label className="text-sm font-semibold">{t("common.enabled")}</Label>
          <Switch checked={enabled} onCheckedChange={onEnabledChange} />
        </div>
        {onLoadExample && (
          <Button
            className="w-full justify-start"
            variant="outline"
            onClick={onLoadExample}
          >
            <Sparkles data-icon="inline-start" />
            {t("workflow.designer.example.load")}
          </Button>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">
          {t("workflow.designer.palette")}
        </p>
        <div className="space-y-1.5">
          {nodeTypes.map((kind) => (
            <WorkflowNodePaletteButton
              key={kind}
              kind={kind}
              selected={selectedKind === kind}
              onClick={() => onAddNode(kind)}
            />
          ))}
        </div>
      </div>
      </div>
    </aside>
  );
}
