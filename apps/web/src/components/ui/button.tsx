import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap border-2 border-ink px-5 text-sm font-bold tracking-[-0.01em] transition-[transform,box-shadow,background-color] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/30 disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground shadow-hard hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-hard-lg active:translate-x-1 active:translate-y-1 active:shadow-none",
        secondary: "bg-card text-foreground shadow-hard-sm hover:bg-secondary active:translate-x-0.5 active:translate-y-0.5 active:shadow-none",
        outline: "bg-transparent text-foreground hover:bg-secondary",
        ghost: "border-transparent bg-transparent text-foreground hover:border-border hover:bg-secondary",
        destructive: "bg-destructive text-white shadow-hard-sm active:translate-x-0.5 active:translate-y-0.5 active:shadow-none",
      },
      size: { default: "h-11", sm: "h-9 min-h-9 px-3", lg: "h-13 min-h-13 px-7 text-base", icon: "size-11 min-h-11 p-0" },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export function Button({ className, variant, size, asChild = false, ...props }: ButtonProps) {
  const Component = asChild ? Slot : "button";
  return <Component className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
