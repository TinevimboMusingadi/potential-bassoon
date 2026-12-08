import type { Metadata } from "next";
import { SettingsPanel } from "./SettingsPanel";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <div className="mx-auto max-w-[720px] px-5 pb-10 pt-10 md:pt-16">
      <p className="eyebrow mb-3">Preferences</p>
      <h1 className="mb-10 font-display text-[52px] text-fg md:text-[64px]">Settings</h1>
      <SettingsPanel />
    </div>
  );
}
