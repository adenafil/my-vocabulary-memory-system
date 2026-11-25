import * as React from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { cn } from "@/lib/utils";

export const Tabs = TabsPrimitive.Root;
export function TabsList({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.List>) {
  return <TabsPrimitive.List data-tabs="" className={cn("inline-flex max-w-full gap-1 overflow-x-auto overscroll-x-contain rounded-2xl border-2 border-ink bg-card p-1 shadow-hard-sm [scrollbar-width:none] [&::-webkit-scrollbar]:hidden", className)} {...props} />;
}
export function TabsTrigger({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return <TabsPrimitive.Trigger className={cn("flex min-h-11 flex-none items-center rounded-xl border-2 border-transparent px-3 text-sm font-bold text-muted-foreground outline-none transition-colors focus-visible:ring-4 focus-visible:ring-ring/50 data-[state=active]:border-sticker-ink data-[state=active]:bg-primary data-[state=active]:text-sticker-ink data-[state=active]:shadow-hard-sm sm:px-4", className)} {...props} />;
}
export function TabsContent({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return <TabsPrimitive.Content className={cn("mt-6 outline-none focus-visible:ring-4 focus-visible:ring-ring/50", className)} {...props} />;
}
