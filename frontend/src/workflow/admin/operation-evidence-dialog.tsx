import { useEffect, useState } from "react";
import { DestructiveConfirmationDialog } from "./destructive-confirmation-dialog";

export function OperationEvidenceDialog({
  open,
  title,
  description,
  reasonLabel,
  reasonHint,
  cancelLabel,
  confirmLabel,
  pending,
  destructive = false,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description: string;
  reasonLabel: string;
  reasonHint: string;
  cancelLabel: string;
  confirmLabel: string;
  pending: boolean;
  destructive?: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (!open) setReason("");
  }, [open]);

  const normalizedReason = reason.trim();
  return (
    <DestructiveConfirmationDialog
      open={open}
      title={title}
      description={description}
      confirmLabel={confirmLabel}
      cancelLabel={cancelLabel}
      pending={pending}
      destructive={destructive}
      reason={reason}
      reasonLabel={reasonLabel}
      reasonDescription={reasonHint}
      reasonRequired
      onReasonChange={setReason}
      onOpenChange={onOpenChange}
      onConfirm={() => onConfirm(normalizedReason)}
    />
  );
}
