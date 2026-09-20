import * as React from "react";
import * as SelectPrimitive from "@radix-ui/react-select";
import { CaretDown, Check } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";

export const Select = SelectPrimitive.Root;
export const SelectValue = SelectPrimitive.Value;

export function SelectTrigger({ className, children, ...props }: React.ComponentProps<typeof SelectPrimitive.Trigger>) {
  return <SelectPrimitive.Trigger className={cn("flex h-11 w-full items-center justify-between border-2 border-border bg-input px-3 text-sm outline-none focus:border-primary focus:ring-4 focus:ring-primary/20 disabled:opacity-50", className)} {...props}>{children}<SelectPrimitive.Icon><CaretDown /></SelectPrimitive.Icon></SelectPrimitive.Trigger>;
}

export function SelectContent({ className, children, position = "popper", ...props }: React.ComponentProps<typeof SelectPrimitive.Content>) {
  return <SelectPrimitive.Portal><SelectPrimitive.Content position={position} sideOffset={4} className={cn("z-[70] min-w-[8rem] overflow-hidden border-2 border-ink bg-popover text-popover-foreground shadow-hard", position === "popper" && "max-h-[min(var(--radix-select-content-available-height,320px),70dvh)] translate-y-1", className)} {...props}><SelectPrimitive.Viewport className="max-h-[inherit] overflow-y-auto overscroll-contain p-1">{children}</SelectPrimitive.Viewport></SelectPrimitive.Content></SelectPrimitive.Portal>;
}

export function SelectItem({ className, children, ...props }: React.ComponentProps<typeof SelectPrimitive.Item>) {
  return <SelectPrimitive.Item className={cn("relative flex min-h-11 w-full cursor-default select-none items-center py-2.5 pl-8 pr-3 text-sm outline-none focus:bg-secondary data-[disabled]:opacity-50", className)} {...props}><span className="absolute left-2 flex size-4 items-center justify-center"><SelectPrimitive.ItemIndicator><Check weight="bold" /></SelectPrimitive.ItemIndicator></span><SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText></SelectPrimitive.Item>;
}
