import { useRef, useState } from "react";

export function useWorkflowDesignerSession({
  initialSelectedNodeID,
  readOnly,
  onClose,
}: {
  initialSelectedNodeID: string;
  readOnly: boolean;
  onClose: () => void;
}) {
  const [selectedNodeID, setSelectedNodeID] = useState(initialSelectedNodeID);
  const [advancedMode, setAdvancedMode] = useState(false);
  const [validationError, setValidationError] = useState("");
  const [discardConfirmationOpen, setDiscardConfirmationOpen] = useState(false);
  const initialSnapshot = useRef<string | undefined>(undefined);

  const hasUnsavedChanges = (currentSnapshot: string) => {
    if (initialSnapshot.current === undefined) {
      initialSnapshot.current = currentSnapshot;
    }
    return currentSnapshot !== initialSnapshot.current;
  };

  const requestClose = (currentSnapshot: string) => {
    if (!readOnly && hasUnsavedChanges(currentSnapshot)) {
      setDiscardConfirmationOpen(true);
      return;
    }
    onClose();
  };

  const confirmDiscard = () => {
    setDiscardConfirmationOpen(false);
    onClose();
  };

  return {
    selectedNodeID,
    setSelectedNodeID,
    advancedMode,
    setAdvancedMode,
    validationError,
    setValidationError,
    discardConfirmationOpen,
    setDiscardConfirmationOpen,
    hasUnsavedChanges,
    requestClose,
    confirmDiscard,
  };
}
