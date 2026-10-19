import * as React from "react";
import * as PopoverPrimitive from "@radix-ui/react-popover";
import { cn } from "@/lib/utils";

export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;
export const PopoverAnchor = PopoverPrimitive.Anchor;
export function PopoverContent({ className, sideOffset = 8, collisionPadding = 16, ...props }: React.ComponentProps<typeof PopoverPrimitive.Content>) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        className={cn(
          "z-50 max-h-[var(--radix-popover-content-available-height,70dvh)] w-[min(280px,calc(100vw-2rem))] overflow-y-auto overscroll-contain rounded-xl border-2 border-ink bg-popover p-4 text-sm leading-relaxed shadow-hard",
          className,
        )}
        {...props}
      />
    </PopoverPrimitive.Portal>
  );
}
