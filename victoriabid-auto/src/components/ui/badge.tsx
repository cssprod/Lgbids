import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";
import { cn } from "@/lib/utils";

export const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap transition-transform duration-200 hover:scale-[1.04] [&_svg]:size-3",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary text-primary-foreground",
        secondary: "border-transparent bg-secondary text-secondary-foreground",
        outline: "bg-card/50 text-foreground",
        tone: "tone-chip",
        success: "border-transparent bg-[color-mix(in_oklch,var(--success)_15%,var(--card))] text-[color-mix(in_oklch,var(--success),var(--foreground)_25%)]",
        warning: "border-transparent bg-[color-mix(in_oklch,var(--warning)_22%,var(--card))] text-[color-mix(in_oklch,var(--warning),black_42%)] dark:text-warning",
        destructive: "border-transparent bg-[color-mix(in_oklch,var(--destructive)_13%,var(--card))] text-[color-mix(in_oklch,var(--destructive),var(--foreground)_20%)]",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

export function Badge({ className, variant, ...props }: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
