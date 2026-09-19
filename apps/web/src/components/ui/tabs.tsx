import * as React from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { cn } from "@/lib/utils";

export const Tabs = TabsPrimitive.Root;
export function TabsList({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.List>) {
  return <TabsPrimitive.List className={cn("inline-flex max-w-full gap-1 overflow-x-auto border-2 border-ink bg-card p-1 shadow-hard-sm", className)} {...props} />;
}
export function TabsTrigger({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return <TabsPrimitive.Trigger className={cn("flex min-h-11 flex-none items-center whitespace-nowrap px-3 text-sm font-bold text-muted-foreground outline-none transition-colors focus-visible:ring-4 focus-visible:ring-primary/20 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground sm:px-4", className)} {...props} />;
}
