"use client";
import { motion } from "framer-motion";
import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

const OPTIONS = [
  { value: "system", label: "System", Icon: Monitor },
  { value: "light", label: "Light", Icon: Sun },
  { value: "dark", label: "Dark", Icon: Moon },
] as const;

function useMounted() {
  const [m, setM] = useState(false);
  useEffect(() => setM(true), []);
  return m;
}

/** Segmented system / light / dark control with a sliding thumb. */
export function ThemeToggle({ className, size = "sm" }: { className?: string; size?: "sm" | "lg" }) {
  const { theme, setTheme } = useTheme();
  const mounted = useMounted();
  const current = mounted ? (theme ?? "system") : undefined;
  const lg = size === "lg";
  return (
    <div
      role="radiogroup"
      aria-label="Theme"
      data-agent-id="theme-toggle"
      className={cn(
        "relative inline-flex items-center rounded-full border border-border bg-surface p-[3px]",
        className,
      )}
    >
      {OPTIONS.map(({ value, label, Icon }) => {
        const active = current === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={label}
            title={label}
            onClick={() => setTheme(value)}
            className={cn(
              "relative inline-flex items-center justify-center gap-2 rounded-full font-medium transition-colors duration-150",
              lg ? "h-10 px-4 text-sm" : "size-7",
              active ? "text-fg" : "text-muted hover:text-fg",
            )}
          >
            {active && (
              <motion.span
                layoutId={`theme-thumb-${size}`}
                className="absolute inset-0 rounded-full border border-border bg-surface-2"
                transition={{ type: "spring", stiffness: 500, damping: 40 }}
              />
            )}
            <Icon className={cn("relative", lg ? "size-4" : "size-[14px]")} strokeWidth={1.75} />
            {lg && <span className="relative">{label}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Compact single button for small headers: cycles system -> light -> dark. */
export function ThemeCycleButton({ className }: { className?: string }) {
  const { theme, setTheme, resolvedTheme } = useTheme();
  const mounted = useMounted();
  const order = ["system", "light", "dark"];
  const next = order[(order.indexOf(theme ?? "system") + 1) % 3];
  const Icon = !mounted ? Sun : theme === "system" ? Monitor : resolvedTheme === "dark" ? Moon : Sun;
  return (
    <button
      type="button"
      data-agent-id="theme-toggle"
      onClick={() => setTheme(next)}
      aria-label={mounted ? `Theme: ${theme}. Switch to ${next}` : "Switch theme"}
      className={cn(
        "inline-flex size-9 items-center justify-center rounded-full border border-border bg-surface text-fg transition-colors hover:bg-surface-2",
        className,
      )}
    >
      <Icon className="size-4" strokeWidth={1.75} />
    </button>
  );
}
