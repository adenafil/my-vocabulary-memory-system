import * as React from "react";
import { cn } from "@/lib/utils";

export function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return <textarea className={cn("flex min-h-28 w-full resize-y rounded-xl border-2 border-ink bg-input px-3 py-2.5 text-sm leading-relaxed outline-none transition-shadow placeholder:text-muted-foreground focus-visible:ring-4 focus-visible:ring-ring/50 disabled:opacity-50", className)} {...props} />;
}
