import {
  Badge,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui";
import { GitBranch } from "lucide-react";
import { useI18n } from "./i18n";

export function WorkflowDesignerHeader({
  hasUnsavedChanges,
  readOnly,
  versionLabel,
  versionOptions = [],
  selectedVersionID,
  onVersionChange,
  enabled,
}: {
  hasUnsavedChanges: boolean;
  readOnly: boolean;
  versionLabel?: string;
  versionOptions?: Array<{
    id: string;
    label: string;
    status: "draft" | "published" | "archived";
  }>;
  selectedVersionID?: string;
  onVersionChange?: (versionID: string) => void;
  enabled: boolean;
}) {
  const { t } = useI18n();
  return (
    <DialogHeader className="border-b bg-background px-6 py-4 text-left">
      <div className="flex min-w-0 items-start justify-between gap-4 pr-8">
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex size-9 items-center justify-center rounded-md border bg-primary/10 text-primary">
              <GitBranch className="size-4" />
            </span>
            <div>
              <DialogTitle className="font-display text-xl font-extrabold tracking-tight">
                {t("workflow.designer.title")}
              </DialogTitle>
              <DialogDescription className="mt-1 max-w-3xl">
                {t("workflow.designer.desc")}
              </DialogDescription>
            </div>
          </div>
        </div>
        <div className="mt-1 flex shrink-0 flex-wrap items-center justify-end gap-2">
          {versionOptions.length ? (
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-muted-foreground">
                {t("workflow.lifecycle.version")}
              </span>
              <Select
                value={selectedVersionID}
                onValueChange={onVersionChange}
                disabled={hasUnsavedChanges}
              >
                <SelectTrigger size="sm" className="w-36">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {versionOptions.map((version) => (
                      <SelectItem key={version.id} value={version.id}>
                        {version.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
          ) : null}
          {hasUnsavedChanges || readOnly ? (
            <Badge
              variant={
                hasUnsavedChanges && !readOnly ? "destructive" : "outline"
              }
            >
              {hasUnsavedChanges && !readOnly
                ? t("workflow.lifecycle.unsavedChanges")
                : versionLabel || t("workflow.lifecycle.readOnlyPublished")}
            </Badge>
          ) : null}
          <Badge variant={enabled ? "default" : "secondary"}>
            {enabled ? t("common.enabled") : t("common.disabled")}
          </Badge>
        </div>
      </div>
    </DialogHeader>
  );
}
