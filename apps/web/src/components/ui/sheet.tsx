import * as React from "react";
import * as SheetPrimitive from "@radix-ui/react-dialog";
import { X } from "@phosphor-icons/react";
import { useSheetDismiss } from "@/lib/use-sheet-dismiss";
import { cn } from "@/lib/utils";

export const Sheet = SheetPrimitive.Root;
export const SheetTrigger = SheetPrimitive.Trigger;
export const SheetClose = SheetPrimitive.Close;

export function SheetContent({ className, children, closeLabel = "Close", ref, ...props }: React.ComponentProps<typeof SheetPrimitive.Content> & { closeLabel?: string }) {
  const overlayRef = React.useRef<HTMLDivElement>(null);
  const closeButtonRef = React.useRef<HTMLButtonElement>(null);
  const { setContentNode: setDismissableNode } = useSheetDismiss({
    overlayRef,
    onDismiss: () => closeButtonRef.current?.click(),
  });
  const setContentNode = React.useCallback((node: HTMLDivElement | null) => {
    setDismissableNode(node);
    if (typeof ref === "function") ref(node);
    else if (ref) (ref as { current: HTMLDivElement | null }).current = node;
  }, [ref, setDismissableNode]);

  return (
    <SheetPrimitive.Portal>
      <SheetPrimitive.Overlay ref={overlayRef} className="fixed inset-0 z-40 bg-overlay/65 data-[state=open]:animate-in data-[state=open]:fade-in data-[state=closed]:animate-out data-[state=closed]:fade-out" />
      <SheetPrimitive.Content
        ref={setContentNode}
        className={cn(
          "fixed inset-y-0 right-0 z-50 flex h-dvh w-full flex-col bg-card pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] shadow-hard-xl focus:outline-none",
          "data-[state=open]:animate-in data-[state=open]:slide-in-from-right data-[state=closed]:animate-out data-[state=closed]:slide-out-to-right",
          "sm:w-[min(560px,calc(100%-2rem))] sm:border-l-2 sm:border-ink",
          className,
        )}
        {...props}
      >
        {children}
        <SheetPrimitive.Close ref={closeButtonRef} className="absolute right-4 top-[calc(env(safe-area-inset-top)+1rem)] grid size-9 place-items-center rounded-lg border-2 border-ink bg-card shadow-hard-sm transition-transform hover:-translate-y-0.5 active:translate-y-0 active:shadow-none" aria-label={closeLabel}>
          <X weight="bold" />
        </SheetPrimitive.Close>
      </SheetPrimitive.Content>
    </SheetPrimitive.Portal>
  );
}

export function SheetHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("shrink-0 space-y-2 border-b-2 border-ink bg-card px-5 pb-4 pr-14 pt-5 sm:px-6 sm:pr-14 sm:pt-6", className)} {...props} />;
}
export function SheetTitle({ className, ...props }: React.ComponentProps<typeof SheetPrimitive.Title>) {
  return <SheetPrimitive.Title className={cn("text-2xl font-black tracking-[-0.035em]", className)} {...props} />;
}
export function SheetDescription({ className, ...props }: React.ComponentProps<typeof SheetPrimitive.Description>) {
  return <SheetPrimitive.Description className={cn("text-sm leading-relaxed text-muted-foreground", className)} {...props} />;
}
export function SheetBody({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-6 sm:px-6", className)} {...props} />;
}
export function SheetFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("shrink-0 border-t-2 border-ink bg-card px-5 py-4 sm:px-6", className)} {...props} />;
}
