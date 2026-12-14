import * as React from "react"

import { cn } from "../../lib/utils"

type InputProps = React.ComponentProps<"input"> & { unstyled?: boolean }

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, unstyled = false, ...props }, ref) => {
    return (
      <input
        type={type}
        className={unstyled ? className : cn(
          "flex h-[42px] w-full rounded-[10px] border border-input bg-white px-3.5 py-2 text-base shadow-[0_1px_2px_rgba(23,25,28,.04)] transition-[border-color,box-shadow,background-color] file:border-0 file:bg-transparent file:text-sm file:font-semibold file:text-foreground placeholder:text-muted-foreground/75 hover:border-primary/35 focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-60 md:text-sm",
          className
        )}
        ref={ref}
        {...props}
      />
    )
  }
)
Input.displayName = "Input"

export { Input }
