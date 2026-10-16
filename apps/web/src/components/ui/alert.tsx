import type * as React from "react";
import { cn } from "@/lib/utils";

export function Alert({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div role="alert" className={cn("rounded-xl border-2 border-destructive bg-destructive/10 p-4 text-sm font-medium text-destructive", className)} {...props} />;
}
