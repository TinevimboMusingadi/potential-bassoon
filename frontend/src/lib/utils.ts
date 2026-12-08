import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const intFmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** Integer AIT, e.g. 1,000 */
export const formatAit = (n: number) => intFmt.format(Math.round(n));

export const titleCase = (s: string) => s.replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

/** Pick light or dark ink to sit on a given hex colour. */
export function readableOn(hex: string): "#0C0A09" | "#FFFFFF" {
  const n = parseInt(hex.replace("#", ""), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return L > 0.4 ? "#0C0A09" : "#FFFFFF";
}

export const sentenceCase = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
