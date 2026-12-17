import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";

import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium uppercase tracking-wider transition-colors",
  {
    variants: {
      variant: {
        default: "border-primary/40 bg-primary/10 text-primary",
        indigo: "border-accent/50 bg-accent/15 text-indigo-300",
        queued: "border-status-queued/40 bg-status-queued/10 text-status-queued",
        running:
          "border-status-running/50 bg-status-running/15 text-status-running",
        awaiting_approval:
          "border-status-awaiting-approval/50 bg-status-awaiting-approval/15 text-status-awaiting-approval",
        done: "border-status-done/40 bg-status-done/10 text-status-done",
        failed: "border-status-failed/50 bg-status-failed/15 text-status-failed",
        outline: "border-border text-muted-foreground",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

export interface BadgeProps
  extends HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { badgeVariants };
