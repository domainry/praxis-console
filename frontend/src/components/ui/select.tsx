import * as React from "react"
import * as SelectPrimitive from "@radix-ui/react-select"
import { Check, ChevronDown } from "lucide-react"

import { cn } from "../../lib/utils"

const EMPTY_VALUE = "__praxis_select_empty__"

export interface SelectOption {
  value: string
  label: React.ReactNode
  disabled?: boolean
  lang?: string
}

function collectOptions(children: React.ReactNode, out: SelectOption[] = []): SelectOption[] {
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return
    if (child.type === React.Fragment) {
      collectOptions((child.props as { children?: React.ReactNode }).children, out)
      return
    }
    if (child.type === "option") {
      const props = child.props as React.OptionHTMLAttributes<HTMLOptionElement>
      const rawValue = props.value != null ? String(props.value) : typeof props.children === "string" ? props.children : ""
      out.push({
        value: rawValue,
        label: props.children,
        disabled: props.disabled,
        lang: props.lang,
      })
    }
  })
  return out
}

function encodeValue(value: string): string {
  return value === "" ? EMPTY_VALUE : value
}

function decodeValue(value: string): string {
  return value === EMPTY_VALUE ? "" : value
}

type SelectProps = Omit<React.ComponentProps<"select">, "onChange" | "value" | "defaultValue"> & {
  unstyled?: boolean
  options?: readonly SelectOption[]
  value?: string
  defaultValue?: string
  placeholder?: string
  onChange?: (event: React.ChangeEvent<HTMLSelectElement>) => void
  onValueChange?: (value: string) => void
}

const Select = React.forwardRef<HTMLButtonElement, SelectProps>(
  (
    {
      className,
      unstyled = false,
      options: providedOptions,
      children,
      value,
      defaultValue,
      onChange,
      onValueChange,
      disabled,
      name,
      required,
      id,
      placeholder,
      "aria-label": ariaLabel,
      "aria-labelledby": ariaLabelledBy,
      "aria-describedby": ariaDescribedBy,
      "aria-invalid": ariaInvalid,
      dir,
    },
    ref,
  ) => {
    const options = React.useMemo(
      () => (providedOptions ? [...providedOptions] : collectOptions(children)),
      [children, providedOptions],
    )
    const controlledValue = value !== undefined ? encodeValue(String(value)) : undefined
    const initialValue = defaultValue !== undefined ? encodeValue(String(defaultValue)) : undefined

    const handleValueChange = React.useCallback(
      (encoded: string) => {
        const next = decodeValue(encoded)
        onValueChange?.(next)
        if (onChange) {
          const target = { value: next, name: name ?? "" }
          onChange({ target, currentTarget: target } as React.ChangeEvent<HTMLSelectElement>)
        }
      },
      [name, onChange, onValueChange],
    )

    return (
      <SelectPrimitive.Root
        value={controlledValue}
        defaultValue={initialValue}
        onValueChange={handleValueChange}
        disabled={disabled}
        name={name}
        required={required}
        dir={dir as "ltr" | "rtl" | undefined}
      >
        <SelectPrimitive.Trigger
          ref={ref}
          id={id}
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          aria-describedby={ariaDescribedBy}
          aria-invalid={ariaInvalid}
          className={
            unstyled
              ? cn("inline-flex items-center justify-between gap-2 whitespace-nowrap", className)
              : cn(
                  "flex h-9 w-full items-center justify-between gap-2 rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 [&>span]:line-clamp-1",
                  className,
                )
          }
        >
          <SelectPrimitive.Value placeholder={placeholder} />
          <SelectPrimitive.Icon asChild>
            <ChevronDown className="size-4 shrink-0 opacity-60" aria-hidden="true" />
          </SelectPrimitive.Icon>
        </SelectPrimitive.Trigger>
        <SelectPrimitive.Portal>
          <SelectPrimitive.Content
            position="popper"
            sideOffset={4}
            className="z-[1200] max-h-72 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-md border border-border bg-popover text-popover-foreground shadow-lg"
          >
            <SelectPrimitive.Viewport className="p-1">
              {options.map((option) => (
                <SelectPrimitive.Item
                  key={option.value || EMPTY_VALUE}
                  value={encodeValue(option.value)}
                  disabled={option.disabled}
                  lang={option.lang}
                  className="relative flex w-full cursor-pointer select-none items-center rounded-sm py-1.5 pl-8 pr-3 text-sm outline-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground"
                >
                  <span className="absolute left-2 flex size-4 items-center justify-center">
                    <SelectPrimitive.ItemIndicator>
                      <Check className="size-3.5" aria-hidden="true" />
                    </SelectPrimitive.ItemIndicator>
                  </span>
                  <SelectPrimitive.ItemText>{option.label}</SelectPrimitive.ItemText>
                </SelectPrimitive.Item>
              ))}
            </SelectPrimitive.Viewport>
          </SelectPrimitive.Content>
        </SelectPrimitive.Portal>
      </SelectPrimitive.Root>
    )
  },
)
Select.displayName = "Select"

export { Select }
