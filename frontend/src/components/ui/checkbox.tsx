import * as React from "react"
import * as CheckboxPrimitive from "@radix-ui/react-checkbox"
import { Check } from "lucide-react"

import { cn } from "../../lib/utils"

type CheckboxProps = Omit<
  React.ComponentPropsWithoutRef<typeof CheckboxPrimitive.Root>,
  "onChange"
> & {
  unstyled?: boolean
  onChange?: (event: React.ChangeEvent<HTMLInputElement>) => void
}

const Checkbox = React.forwardRef<
  React.ElementRef<typeof CheckboxPrimitive.Root>,
  CheckboxProps
>(({ className, unstyled = false, onChange, onCheckedChange, name, value, ...props }, ref) => {
  const handleCheckedChange = React.useCallback(
    (checked: CheckboxPrimitive.CheckedState) => {
      onCheckedChange?.(checked)
      if (onChange) {
        const target = { checked: checked === true, name: name ?? "", value: value ?? "on" }
        onChange({ target, currentTarget: target } as React.ChangeEvent<HTMLInputElement>)
      }
    },
    [name, onChange, onCheckedChange, value],
  )

  return (
    <CheckboxPrimitive.Root
      ref={ref}
      name={name}
      value={value}
      onCheckedChange={handleCheckedChange}
      className={
        unstyled
          ? className
          : cn(
              "peer inline-flex size-4 shrink-0 items-center justify-center rounded border border-input bg-background text-primary-foreground shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:border-primary data-[state=checked]:bg-primary",
              className,
            )
      }
      {...props}
    >
      <CheckboxPrimitive.Indicator className="flex items-center justify-center text-current">
        <Check className="size-3" strokeWidth={2.5} aria-hidden="true" />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  )
})
Checkbox.displayName = "Checkbox"

export { Checkbox }
