import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";
import { cn } from "@/lib/utils";

export const badgeVariants = cva(
  "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full text-xs font-medium leading-none [&_svg]:size-3",
  {
    variants: {
      variant: {
        neutral: "bg-surface-2 px-2.5 py-1.5 text-fg",
        outline: "border border-border px-2.5 py-[5px] text-fg",
        muted: "border border-border px-2.5 py-[5px] text-muted",
        success: "bg-[color-mix(in_oklab,var(--success)_12%,transparent)] px-2.5 py-1.5 text-success",
        danger: "bg-[color-mix(in_oklab,var(--danger)_12%,transparent)] px-2.5 py-1.5 text-danger",
        /** AI presence only */
        ai: "ai-ring px-2.5 py-1.5 text-fg",
        solid: "bg-accent px-2.5 py-1.5 text-accent-fg",
      },
    },
    defaultVariants: { variant: "neutral" },
  },
);

export function Badge({
  className,
  variant,
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
