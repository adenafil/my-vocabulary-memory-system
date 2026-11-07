import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;
export function DialogContent({ className, children, ...props }: React.ComponentProps<typeof DialogPrimitive.Content>) {
  return <DialogPrimitive.Portal><DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-overlay/65 data-[state=open]:animate-in data-[state=closed]:animate-out" /><DialogPrimitive.Content className={cn("album-card fixed left-1/2 top-1/2 z-50 flex max-h-[90dvh] w-[min(620px,calc(100%-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border-2 border-ink bg-card shadow-hard-xl focus:outline-none", className)} {...props}>{children}<DialogPrimitive.Close className="absolute right-4 top-4 grid size-9 place-items-center rounded-lg border-2 border-ink bg-card shadow-hard-sm transition-transform hover:-translate-y-0.5 active:translate-y-0 active:shadow-none" aria-label="Close"><X weight="bold" /></DialogPrimitive.Close></DialogPrimitive.Content></DialogPrimitive.Portal>;
}
/** Pinned header bar: it never scrolls, and the close chip sits clear of its content. */
export function DialogHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) { return <div className={cn("shrink-0 space-y-2 border-b-2 border-ink bg-card px-5 pb-4 pr-14 pt-5 sm:px-6 sm:pr-14 sm:pt-6", className)} {...props} />; }
/** The only scrolling region in a dialog. Its scrollbar is hidden at every screen size. */
export function DialogBody({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) { return <div className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:px-6", className)} {...props} />; }
/** Pinned footer bar for dialog actions and always-visible notes. */
export function DialogFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) { return <div className={cn("shrink-0 border-t-2 border-ink bg-card px-5 pb-4 pt-4 sm:px-6 sm:pb-5", className)} {...props} />; }
export function DialogTitle({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) { return <DialogPrimitive.Title className={cn("text-2xl font-black tracking-[-0.035em]", className)} {...props} />; }
export function DialogDescription({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Description>) { return <DialogPrimitive.Description className={cn("text-sm leading-relaxed text-muted-foreground", className)} {...props} />; }
