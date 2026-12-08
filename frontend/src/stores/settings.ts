"use client";
import { create } from "zustand";
import { persist } from "zustand/middleware";

type SettingsState = {
  lowData: boolean;
  setLowData: (v: boolean) => void;
};

/** Client preferences, persisted to localStorage ("musika-settings"). */
export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      lowData: false,
      setLowData: (lowData) => set({ lowData }),
    }),
    { name: "musika-settings" },
  ),
);
