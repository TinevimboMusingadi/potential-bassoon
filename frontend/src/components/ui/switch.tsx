"use client";
import { cn } from "@/lib/utils";

export function Switch({
  checked,
  onCheckedChange,
  label,
  className,
  id,
}: {
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
  label: string;
  className?: string;
  id?: string;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        "relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors duration-200",
        checked ? "border-accent bg-accent" : "border-border-strong bg-surface-2",
        className,
      )}
    >
      <span
        className={cn(
          "inline-block size-5 rounded-full shadow-sm transition-transform duration-200 ease-[var(--ease-out)]",
          checked ? "translate-x-[22px] bg-accent-fg" : "translate-x-[3px] bg-[var(--text-muted)]",
        )}
      />
    </button>
  );
}
