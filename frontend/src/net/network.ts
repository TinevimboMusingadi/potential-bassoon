"use client";
/**
 * Low-internet detection (PLAN §8).
 *  - navigator.connection: effectiveType / downlink / saveData (Chrome, Android)
 *  - our own ping: GET /health RTT every 15 s; RTT > 800 ms or 2 failures → LOW
 *  - navigator.onLine false → OFFLINE
 * The effective mode combines detection with the user's setting (auto / on / off) and is
 * announced to the server as `{"type":"net.mode"}` so the other device can follow.
 */
import { useEffect } from "react";
import { create } from "zustand";
import { pingHealth } from "@/realtime/agentApi";
import { sendRealtime } from "@/realtime/connection";
import type { NetMode } from "@/realtime/events";
import { useSettings } from "@/stores/settings";

type Conn = { effectiveType?: string; downlink?: number; rtt?: number; saveData?: boolean } & EventTarget;

export type NetState = {
  online: boolean;
  effectiveType?: string;
  downlink?: number;
  saveData: boolean;
  rtt: number | null;
  failures: number;
  /** what the network looks like */
  detected: NetMode;
  /** what the app does (detection + the user's low-data setting) */
  effective: NetMode;
};

const PING_MS = 15_000;
const SLOW_RTT = 800;

export const useNet = create<NetState>()(() => ({
  online: true,
  saveData: false,
  rtt: null,
  failures: 0,
  detected: "normal",
  effective: "normal",
}));

function connection(): Conn | undefined {
  return (navigator as Navigator & { connection?: Conn }).connection;
}

function recompute() {
  const s = useNet.getState();
  const slowType = s.effectiveType === "slow-2g" || s.effectiveType === "2g";
  const slowLink = s.downlink !== undefined && s.downlink > 0 && s.downlink < 0.4;
  const detected: NetMode = !s.online
    ? "offline"
    : s.saveData || slowType || slowLink || (s.rtt ?? 0) > SLOW_RTT || s.failures >= 2
      ? "low"
      : "normal";
  const settings = useSettings.getState();
  settings.setAutoLowData(detected !== "normal");
  const low = useSettings.getState().lowData;
  const effective: NetMode = detected === "offline" ? "offline" : low ? "low" : "normal";
  const prev = s.effective;
  useNet.setState({ detected, effective });
  if (effective !== prev) sendRealtime({ type: "net.mode", mode: effective });
}

let started = false;
export function startNetMonitor() {
  if (started || typeof window === "undefined") return;
  started = true;
  const readConn = () => {
    const c = connection();
    useNet.setState({
      online: navigator.onLine,
      effectiveType: c?.effectiveType,
      downlink: c?.downlink,
      saveData: !!c?.saveData,
    });
    recompute();
  };
  readConn();
  window.addEventListener("online", () => {
    readConn();
    void ping();
  });
  window.addEventListener("offline", readConn);
  connection()?.addEventListener?.("change", readConn);
  useSettings.subscribe((s, p) => {
    if (s.lowData !== p.lowData || s.lowDataMode !== p.lowDataMode) recompute();
  });

  let inflight = false;
  const ping = async () => {
    if (inflight || !navigator.onLine) return;
    inflight = true;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 5000);
    try {
      const rtt = await pingHealth(ctrl.signal);
      useNet.setState({ rtt: Math.round(rtt), failures: 0 });
    } catch {
      useNet.setState((s) => ({ failures: s.failures + 1 }));
    } finally {
      clearTimeout(t);
      inflight = false;
      recompute();
    }
  };
  void ping();
  setInterval(() => {
    if (document.visibilityState === "visible") void ping();
  }, PING_MS);
}

export function useNetMonitor() {
  useEffect(() => startNetMonitor(), []);
}

/** The effective mode: "normal" | "low" | "offline". */
export const useNetMode = () => useNet((s) => s.effective);
