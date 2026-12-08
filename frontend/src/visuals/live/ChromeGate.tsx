"use client";
import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";

/** True inside the /stage "screen" iframe (same-origin embed of the app). */
export function useEmbedded() {
  return useSyncExternalStore(
    () => () => undefined,
    () => window.self !== window.top,
    () => false,
  );
}

/** Full-bleed routes that bring their own chrome (the projector, pairing). */
const BARE = ["/stage", "/pair"];

/**
 * Layout gate for site chrome (header, footer, dock). Hidden on bare routes; `embed="hide"` also hides
 * it inside the stage's embedded screen (the dock and footer would be noise on a projector).
 */
export function ChromeGate({ children, embed = "show" }: { children: React.ReactNode; embed?: "show" | "hide" }) {
  const pathname = usePathname();
  const embedded = useEmbedded();
  if (BARE.some((p) => pathname === p || pathname.startsWith(p + "/"))) return null;
  if (embedded && embed === "hide") return null;
  return <>{children}</>;
}
