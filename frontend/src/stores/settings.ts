"use client";
import { create } from "zustand";
import { persist } from "zustand/middleware";

/** "auto" follows the network monitor (src/net); "on"/"off" are manual overrides. */
export type LowDataMode = "auto" | "on" | "off";

type SettingsState = {
  /** Effective low-data flag. Components read this (thumbnails, calmer motion, text voice). */
  lowData: boolean;
  lowDataMode: LowDataMode;
  /** Manual toggle (settings page): sets the mode to on/off. */
  setLowData: (v: boolean) => void;
  setLowDataMode: (m: LowDataMode) => void;
  /** Used by the network monitor; only applies in "auto" mode. */
  setAutoLowData: (v: boolean) => void;
};

/** Client preferences, persisted to localStorage ("musika-settings"). */
export const useSettings = create<SettingsState>()(
  persist(
    (set, get) => ({
      lowData: false,
      lowDataMode: "auto",
      setLowData: (lowData) => set({ lowData, lowDataMode: lowData ? "on" : "off" }),
      setLowDataMode: (lowDataMode) =>
        set(lowDataMode === "auto" ? { lowDataMode } : { lowDataMode, lowData: lowDataMode === "on" }),
      setAutoLowData: (v) => {
        if (get().lowDataMode === "auto" && get().lowData !== v) set({ lowData: v });
      },
    }),
    {
      name: "musika-settings",
      // Older saves only had `lowData`: keep a saved "on" as a manual choice.
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<SettingsState>;
        const lowDataMode = p.lowDataMode ?? (p.lowData ? "on" : "auto");
        return { ...current, ...p, lowDataMode };
      },
    },
  ),
);
