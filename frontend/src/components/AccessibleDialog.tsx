import * as DialogPrimitive from "@radix-ui/react-dialog"
import { useEffect, type ReactNode } from "react"

import { cn } from "@/lib/utils"

export function AccessibleDialog({
  ariaLabel,
  backdropClassName = "dialog-backdrop",
  className,
  children,
  onClose,
}: {
  ariaLabel: string
  backdropClassName?: string
  className?: string
  children: ReactNode
  onClose: () => void
}) {
  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    return () => {
      previousFocus?.focus()
    }
  }, [])

  return (
    <DialogPrimitive.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className={backdropClassName}>
          <DialogPrimitive.Content
            aria-label={ariaLabel}
            aria-describedby={undefined}
            className={cn("editor-dialog", className)}
            onOpenAutoFocus={(event) => {
              const content = event.currentTarget as HTMLElement | null
              if (!content) return
              const active = document.activeElement instanceof HTMLElement ? document.activeElement : null
              if (active && content.contains(active) && active !== content) {
                event.preventDefault()
              }
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault()
            }}
          >
            <DialogPrimitive.Title className="sr-only">{ariaLabel}</DialogPrimitive.Title>
            {children}
          </DialogPrimitive.Content>
        </DialogPrimitive.Overlay>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
