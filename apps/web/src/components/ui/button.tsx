import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-xl border-2 px-5 font-heading text-sm font-bold tracking-[-0.01em] transition-[transform,box-shadow,background-color] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "border-sticker-ink bg-primary text-primary-foreground shadow-hard hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-hard-hover active:translate-x-[3px] active:translate-y-[3px] active:shadow-none",
        secondary: "border-ink bg-card text-foreground shadow-hard-sm hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-hard active:translate-x-[3px] active:translate-y-[3px] active:shadow-none",
        outline: "border-ink bg-transparent text-foreground hover:bg-secondary",
        ghost: "border-transparent bg-transparent text-foreground hover:border-border hover:bg-secondary",
        destructive: "border-sticker-ink bg-destructive text-destructive-foreground shadow-hard-sm hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-hard active:translate-x-[3px] active:translate-y-[3px] active:shadow-none",
        ivory: "border-sticker-ink bg-sticker-ivory text-sticker-ink shadow-hard-sm hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-hard active:translate-x-[3px] active:translate-y-[3px] active:shadow-none",
        pink: "border-sticker-ink bg-sticker-pink text-sticker-ink shadow-hard-sm hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-hard active:translate-x-[3px] active:translate-y-[3px] active:shadow-none",
        lime: "border-sticker-ink bg-sticker-lime text-sticker-ink shadow-hard-sm hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-hard active:translate-x-[3px] active:translate-y-[3px] active:shadow-none",
        cyan: "border-sticker-ink bg-sticker-cyan text-sticker-ink shadow-hard-sm hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-hard active:translate-x-[3px] active:translate-y-[3px] active:shadow-none",
      },
      size: { default: "h-11", sm: "h-9 min-h-9 rounded-lg px-3", lg: "h-13 min-h-13 rounded-2xl px-7 text-base", icon: "size-11 min-h-11 p-0", iconSm: "size-9 min-h-9 rounded-lg p-0" },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  ref?: React.Ref<HTMLButtonElement> | undefined;
}

export function Button({ className, variant, size, asChild = false, ...props }: ButtonProps) {
  const Component = asChild ? Slot : "button";
  return <Component className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
