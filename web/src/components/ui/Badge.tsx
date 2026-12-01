import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium tracking-wide border transition-colors",
  {
    variants: {
      variant: {
        default:
          "bg-[var(--koma-surface-elevated)] text-[var(--koma-text)] border-[var(--koma-border)]",
        accent:
          "bg-[var(--koma-accent)] text-[var(--koma-accent-fg)] border-transparent",
        soft:
          "bg-[var(--koma-secondary)]/45 text-[var(--koma-text)] border-[var(--koma-border)]",
        success:
          "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
        warning:
          "bg-amber-500/15 text-amber-400 border-amber-500/30",
        error:
          "bg-rose-500/15 text-rose-400 border-rose-500/30",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
