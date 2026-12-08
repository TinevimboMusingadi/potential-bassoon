"use client";
import type * as React from "react";
import { cn } from "@/lib/utils";

/** Toggleable filter chip (pill). */
export function Chip({
  active,
  className,
  children,
  swatch,
  ...props
}: React.ComponentProps<"button"> & { active?: boolean; swatch?: string }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={cn(
        "inline-flex h-9 shrink-0 items-center gap-2 rounded-full border px-3.5 text-[13px] font-medium transition-colors duration-150",
        active
          ? "border-accent bg-accent text-accent-fg"
          : "border-border bg-surface text-fg hover:border-border-strong",
        className,
      )}
      {...props}
    >
      {swatch && (
        <span
          aria-hidden
          className="size-3 rounded-full ring-1 ring-inset ring-[color-mix(in_oklab,var(--text)_18%,transparent)]"
          style={{ background: swatch }}
        />
      )}
      {children}
    </button>
  );
}
