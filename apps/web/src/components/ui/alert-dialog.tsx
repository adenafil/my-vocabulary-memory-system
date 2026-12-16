import * as React from "react";
import * as AlertDialogPrimitive from "@radix-ui/react-alert-dialog";
import { cn } from "@/lib/utils";
import { Button } from "./button";

export const AlertDialog = AlertDialogPrimitive.Root;
export const AlertDialogTrigger = AlertDialogPrimitive.Trigger;
export function AlertDialogContent({ className, overlayClassName, ...props }: React.ComponentProps<typeof AlertDialogPrimitive.Content> & { overlayClassName?: string }) {
  return <AlertDialogPrimitive.Portal><AlertDialogPrimitive.Overlay className={cn("fixed inset-0 z-40 bg-overlay/65", overlayClassName)} /><AlertDialogPrimitive.Content className={cn("album-card fixed left-1/2 top-1/2 z-50 w-[min(480px,calc(100%-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-2xl border-2 border-ink bg-card p-6 shadow-hard-xl", className)} {...props} /></AlertDialogPrimitive.Portal>;
}
export function AlertDialogHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) { return <div className={cn("space-y-2", className)} {...props} />; }
export function AlertDialogFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) { return <div className={cn("mt-6 flex justify-end gap-3", className)} {...props} />; }
export function AlertDialogTitle({ className, ...props }: React.ComponentProps<typeof AlertDialogPrimitive.Title>) { return <AlertDialogPrimitive.Title className={cn("text-xl font-black tracking-tight", className)} {...props} />; }
export function AlertDialogDescription({ className, ...props }: React.ComponentProps<typeof AlertDialogPrimitive.Description>) { return <AlertDialogPrimitive.Description className={cn("text-sm leading-relaxed text-muted-foreground", className)} {...props} />; }
// Radix's asChild belongs to the primitive that already wraps the Button, so it
// must not be forwarded to ButtonProps (which has its own optional asChild).
export function AlertDialogCancel({ asChild: _asChild, ...props }: React.ComponentProps<typeof AlertDialogPrimitive.Cancel>) { return <AlertDialogPrimitive.Cancel asChild><Button variant="secondary" {...props} /></AlertDialogPrimitive.Cancel>; }
export function AlertDialogAction({ asChild: _asChild, ...props }: React.ComponentProps<typeof AlertDialogPrimitive.Action>) { return <AlertDialogPrimitive.Action asChild><Button variant="destructive" {...props} /></AlertDialogPrimitive.Action>; }
