import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  DialogFooter,
} from "./ui";
import { Rocket, Save } from "lucide-react";
import { useI18n } from "./i18n";

export function WorkflowDesignerActions({
  error,
  readOnly,
  saving,
  canEnable,
  onClose,
  onSimulate,
  onSave,
  onSaveAndEnable,
  discardConfirmationOpen,
  onDiscardConfirmationChange,
  onConfirmDiscard,
}: {
  error: string;
  readOnly: boolean;
  saving: boolean;
  canEnable: boolean;
  onClose: () => void;
  onSimulate?: () => void;
  onSave: () => void;
  onSaveAndEnable: () => void;
  discardConfirmationOpen: boolean;
  onDiscardConfirmationChange: (open: boolean) => void;
  onConfirmDiscard: () => void;
}) {
  const { t } = useI18n();
  return (
    <>
      <DialogFooter className="items-center border-t bg-background px-6 py-3 sm:justify-between">
        <div className="min-h-5 flex-1 text-sm text-destructive">{error}</div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={onClose}>
            {readOnly ? t("common.close") : t("common.cancel")}
          </Button>
          {!readOnly ? (
            <>
              <Button variant="outline" disabled={saving || !onSimulate} title={onSimulate ? undefined : "当前审批服务未提供模拟接口"} onClick={onSimulate}>
                {t("workflow.simulate")}
              </Button>
              <Button variant="outline" disabled={saving} onClick={onSave}>
                <Save data-icon="inline-start" />
                {t("common.save")}
              </Button>
              {canEnable ? (
                <Button disabled={saving} onClick={onSaveAndEnable}>
                  <Rocket data-icon="inline-start" />
                  {t("workflow.lifecycle.saveAndEnable")}
                </Button>
              ) : null}
            </>
          ) : null}
        </div>
      </DialogFooter>
      <AlertDialog
        open={discardConfirmationOpen}
        onOpenChange={onDiscardConfirmationChange}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("forms.discard.title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("forms.discard.desc")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>
              {t("forms.discard.keepEditing")}
            </AlertDialogCancel>
            <AlertDialogAction onClick={onConfirmDiscard}>
              {t("forms.discard.action")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
