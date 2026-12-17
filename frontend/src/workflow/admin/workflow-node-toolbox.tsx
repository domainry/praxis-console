import { Button } from "./ui";
import { useI18n } from "./i18n";
import { cn } from "@/lib/utils";
import {
  WORKFLOW_NODE_ICONS,
  type WorkflowNodeType,
} from "./workflow-canvas-node";

export const DEVELOPED_WORKFLOW_NODE_TYPES: WorkflowNodeType[] = [
  "trigger",
  "condition",
  "approval",
  "cc",
  "action",
  "agent_task",
];

export function WorkflowNodePaletteButton({
  kind,
  selected,
  onClick,
}: {
  kind: WorkflowNodeType;
  selected: boolean;
  onClick: () => void;
}) {
  const Icon = WORKFLOW_NODE_ICONS[kind];
  const { t } = useI18n();
  return (
    <Button
      type="button"
      variant="ghost"
      className={cn(
        "h-10 w-full justify-start gap-2 rounded-md border border-transparent px-3 text-sm font-semibold",
        selected
          ? "border-primary/30 bg-primary/10 text-primary"
          : "hover:border-border hover:bg-muted",
      )}
      onClick={onClick}
    >
      <Icon className="size-4" />
      {t(`workflow.designer.node.${kind}`)}
    </Button>
  );
}
