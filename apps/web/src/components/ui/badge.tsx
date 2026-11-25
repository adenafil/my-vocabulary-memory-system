import type * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva("badge inline-flex items-center gap-1 rounded-full border-2 px-2.5 py-0.5 font-mono text-[0.6875rem] font-bold uppercase tracking-[0.1em]", {
  variants: { variant: { default: "border-sticker-ink bg-sticker-yellow text-sticker-ink", secondary: "border-sticker-ink bg-sticker-purple text-sticker-ink", outline: "border-ink bg-card text-foreground", destructive: "border-sticker-ink bg-destructive text-destructive-foreground" } },
  defaultVariants: { variant: "default" },
});

export function Badge({ className, variant, ...props }: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
