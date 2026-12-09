"use client";
import { Monitor, MonitorSmartphone, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";
import { PairPanel } from "@/app/pair/PairPanel";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { useSettings } from "@/stores/settings";

const THEMES = [
  { value: "system", label: "System", Icon: Monitor },
  { value: "light", label: "Light", Icon: Sun },
  { value: "dark", label: "Dark", Icon: Moon },
] as const;

function Preview({ mode }: { mode: "light" | "dark" | "system" }) {
  const panel = (cls: string) => (
    <div className={cn(cls, "flex h-full flex-col gap-1.5 bg-[var(--bg)] p-2.5")}>
      <div className="h-1.5 w-8 rounded-full bg-[var(--text)]" />
      <div className="mt-auto grid grid-cols-2 gap-1.5">
        <div className="aspect-[4/5] rounded-[4px] bg-[var(--surface-2)]" />
        <div className="aspect-[4/5] rounded-[4px] bg-[var(--surface-2)]" />
      </div>
    </div>
  );
  return (
    <div className="h-24 overflow-hidden rounded-lg border border-border">
      {mode === "system" ? (
        <div className="grid h-full grid-cols-2">
          {panel("light")}
          {panel("dark")}
        </div>
      ) : (
        panel(mode)
      )}
    </div>
  );
}

export function SettingsPanel() {
  const { theme, setTheme } = useTheme();
  const { lowData, setLowData } = useSettings();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const current = mounted ? theme : undefined;
  const [pairing, setPairing] = useState(false);

  return (
    <div className="flex flex-col gap-6">
      <Card className="p-6 md:p-8">
        <h2 className="text-lg font-semibold tracking-[-0.02em] text-fg">Appearance</h2>
        <p className="mt-1 text-sm text-muted">Dark mode is made for the stage. Light reads best in daylight.</p>
        <div role="radiogroup" aria-label="Theme" className="mt-6 grid grid-cols-3 gap-3">
          {THEMES.map(({ value, label, Icon }) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={current === value}
              onClick={() => setTheme(value)}
              data-agent-id={`settings-theme-${value}`}
              className={cn(
                "flex flex-col gap-3 rounded-xl border p-2 pb-3 text-left transition-colors",
                current === value ? "border-fg" : "border-border hover:border-border-strong",
              )}
            >
              <Preview mode={value} />
              <span className="flex items-center gap-2 px-1 text-sm font-medium text-fg">
                <Icon className="size-4" strokeWidth={1.75} />
                {label}
              </span>
            </button>
          ))}
        </div>
      </Card>

      <Card className="p-6 md:p-8">
        <div className="flex items-start justify-between gap-6">
          <div>
            <label htmlFor="low-data" className="text-lg font-semibold tracking-[-0.02em] text-fg">
              Low-data mode
            </label>
            <p className="mt-1 max-w-md text-sm text-muted">
              Smaller photos, calmer motion and text replies instead of voice. Made for patchy networks.
            </p>
          </div>
          <Switch id="low-data" checked={mounted && lowData} onCheckedChange={setLowData} label="Low-data mode" />
        </div>
      </Card>

      <Card className="p-6 md:p-8" data-agent-id="settings-pair">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-semibold tracking-[-0.02em] text-fg">
              <MonitorSmartphone className="size-[18px]" strokeWidth={1.75} /> Pair a screen
            </h2>
            <p className="mt-1 max-w-md text-sm text-muted">
              Put your agent on a projector or TV. The big screen follows what it browses and every negotiation.
            </p>
          </div>
          {!pairing && (
            <Button variant="secondary" onClick={() => setPairing(true)} data-agent-id="settings-pair-start" className="shrink-0">
              Show pairing code
            </Button>
          )}
        </div>
        {pairing && <PairPanel className="mt-8 border-t border-border pt-8" />}
      </Card>
    </div>
  );
}
