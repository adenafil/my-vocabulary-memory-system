import * as React from "react";
import * as AlertDialogPrimitive from "@radix-ui/react-alert-dialog";
import { cn } from "@/lib/utils";
import { Button } from "./button";

export const AlertDialog = AlertDialogPrimitive.Root;
export const AlertDialogTrigger = AlertDialogPrimitive.Trigger;
export function AlertDialogContent({ className, ...props }: React.ComponentProps<typeof AlertDialogPrimitive.Content>) {
  return <AlertDialogPrimitive.Portal><AlertDialogPrimitive.Overlay className="fixed inset-0 z-40 bg-overlay/70 backdrop-blur-[2px]" /><AlertDialogPrimitive.Content className={cn("fixed left-1/2 top-1/2 z-50 w-[min(480px,calc(100%-2rem))] -translate-x-1/2 -translate-y-1/2 border-2 border-ink bg-background p-6 shadow-hard-xl", className)} {...props} /></AlertDialogPrimitive.Portal>;
}
export function AlertDialogHeader(props: React.HTMLAttributes<HTMLDivElement>) { return <div className="space-y-2" {...props} />; }
export function AlertDialogFooter(props: React.HTMLAttributes<HTMLDivElement>) { return <div className="mt-6 flex justify-end gap-3" {...props} />; }
export function AlertDialogTitle(props: React.ComponentProps<typeof AlertDialogPrimitive.Title>) { return <AlertDialogPrimitive.Title className="text-xl font-black tracking-tight" {...props} />; }
export function AlertDialogDescription(props: React.ComponentProps<typeof AlertDialogPrimitive.Description>) { return <AlertDialogPrimitive.Description className="text-sm leading-relaxed text-muted-foreground" {...props} />; }
export function AlertDialogCancel(props: React.ComponentProps<typeof AlertDialogPrimitive.Cancel>) { return <AlertDialogPrimitive.Cancel asChild><Button variant="secondary" {...props} /></AlertDialogPrimitive.Cancel>; }
export function AlertDialogAction(props: React.ComponentProps<typeof AlertDialogPrimitive.Action>) { return <AlertDialogPrimitive.Action asChild><Button variant="destructive" {...props} /></AlertDialogPrimitive.Action>; }
