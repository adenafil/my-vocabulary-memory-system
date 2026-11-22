import * as React from "react";
import * as SelectPrimitive from "@radix-ui/react-select";
import { CaretDown, Check } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";

export const Select = SelectPrimitive.Root;
export const SelectValue = SelectPrimitive.Value;

export function SelectTrigger({ className, children, ...props }: React.ComponentProps<typeof SelectPrimitive.Trigger>) {
  return <SelectPrimitive.Trigger className={cn("flex min-h-11 w-full min-w-0 items-center justify-between gap-2 overflow-hidden rounded-xl border-2 border-ink bg-input px-3 text-sm outline-none focus-visible:ring-4 focus-visible:ring-ring/50 disabled:opacity-50", className)} {...props}><span className="min-w-0 max-w-full flex-1 truncate text-left">{children}</span><SelectPrimitive.Icon className="shrink-0"><CaretDown /></SelectPrimitive.Icon></SelectPrimitive.Trigger>;
}

export function SelectContent({ className, children, position = "popper", collisionPadding = 16, ...props }: React.ComponentProps<typeof SelectPrimitive.Content>) {
  return <SelectPrimitive.Portal><SelectPrimitive.Content position={position} sideOffset={4} collisionPadding={collisionPadding} className={cn("z-[70] min-w-[8rem] overflow-hidden rounded-xl border-2 border-ink bg-popover text-popover-foreground shadow-hard", position === "popper" && "max-h-[min(var(--radix-select-content-available-height,320px),70dvh)] w-[var(--radix-select-trigger-width,100%)] max-w-[calc(100vw-2rem)] translate-y-1", className)} {...props}><SelectPrimitive.Viewport className="max-h-[inherit] max-w-full overflow-x-hidden overflow-y-auto overscroll-contain p-1">{children}</SelectPrimitive.Viewport></SelectPrimitive.Content></SelectPrimitive.Portal>;
}

export function SelectItem({ className, children, ...props }: React.ComponentProps<typeof SelectPrimitive.Item>) {
  return <SelectPrimitive.Item className={cn("relative flex min-h-11 w-full min-w-0 max-w-full cursor-default select-none items-center overflow-hidden rounded-lg py-2.5 pl-8 pr-3 text-sm outline-none focus:bg-secondary data-[disabled]:opacity-50", className)} {...props}><span className="absolute left-2 flex size-4 items-center justify-center"><SelectPrimitive.ItemIndicator><Check weight="bold" /></SelectPrimitive.ItemIndicator></span><SelectPrimitive.ItemText className="min-w-0 max-w-full flex-1 whitespace-normal break-words [overflow-wrap:anywhere]">{children}</SelectPrimitive.ItemText></SelectPrimitive.Item>;
}
