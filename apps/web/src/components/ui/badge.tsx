import type * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva("inline-flex items-center border-2 border-ink px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-[0.08em]", {
  variants: { variant: { default: "bg-primary text-primary-foreground", secondary: "bg-secondary text-foreground", outline: "bg-card text-foreground", destructive: "bg-destructive text-white" } },
  defaultVariants: { variant: "default" },
});

export function Badge({ className, variant, ...props }: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
