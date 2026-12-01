import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[3px] text-sm font-semibold tracking-tight transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--koma-ring)] disabled:pointer-events-none disabled:opacity-45 cursor-pointer active:translate-y-[1px]",
  {
    variants: {
      variant: {
        primary:
          "bg-[var(--koma-accent)] text-[var(--koma-accent-fg)] hover:bg-[var(--koma-accent-hover)]",
        plate:
          "koma-plate font-graphic text-xs uppercase tracking-wider",
        secondary:
          "bg-[var(--koma-surface-elevated)] text-[var(--koma-text)] hover:bg-[var(--koma-border)] border border-[var(--koma-border)]",
        outline:
          "border border-[var(--koma-border-strong)] bg-transparent text-[var(--koma-text)] hover:bg-[var(--koma-surface-elevated)]",
        ghost:
          "bg-transparent text-[var(--koma-text-muted)] hover:text-[var(--koma-text)] hover:bg-[var(--koma-surface-elevated)]",
        danger:
          "bg-rose-600 text-white hover:bg-rose-500",
      },
      size: {
        sm: "h-8 px-3 text-xs",
        md: "h-10 px-4 text-sm",
        lg: "h-11 px-6 text-sm",
        icon: "h-9 w-9 p-0",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "md",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => (
    <button
      ref={ref}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  ),
);
Button.displayName = "Button";
