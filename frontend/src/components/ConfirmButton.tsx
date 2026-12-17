import { useState } from "react";
import { AccessibleDialog } from "./AccessibleDialog";
import { Button, type ButtonProps } from "./ui/button";

export function ConfirmButton({
  message,
  onConfirm,
  children,
  ...button
}: Omit<ButtonProps, "onClick"> & {
  message?: string;
  onConfirm: () => void;
}) {
  const [open, show] = useState(false);
  const close = () => show(false);
  return (
    <>
      <Button
        unstyled
        type="button"
        {...button}
        onClick={() => (message ? show(true) : onConfirm())}
      >
        {children}
      </Button>
      {open && (
        <AccessibleDialog
          ariaLabel="确认操作"
          className="action-confirm"
          onClose={close}
        >
          <header>
            <h2>确认操作</h2>
          </header>
          <div className="editor-fields">{message}</div>
          <footer>
            <Button variant="outline" onClick={close}>
              取消
            </Button>
            <Button
              disabled={button.disabled}
              onClick={() => {
                close();
                onConfirm();
              }}
            >
              确认
            </Button>
          </footer>
        </AccessibleDialog>
      )}
    </>
  );
}
