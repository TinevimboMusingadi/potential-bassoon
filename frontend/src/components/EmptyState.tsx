import type * as React from "react";
import { cn } from "@/lib/utils";

/** Calm, premium empty state: dashed studio frame + serif line. */
export function EmptyState({
  title,
  body,
  action,
  icon,
  className,
}: {
  title: string;
  body?: string;
  action?: React.ReactNode;
  icon?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "studio flex flex-col items-center justify-center gap-3 rounded-[var(--radius-card)] border border-dashed border-border-strong px-6 py-16 text-center",
        className,
      )}
    >
      {icon}
      <p className="font-display text-[28px] text-fg md:text-[32px]">{title}</p>
      {body && <p className="max-w-sm text-sm text-muted">{body}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}
