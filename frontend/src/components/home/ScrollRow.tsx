"use client";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Horizontal snap row with edge fades and prev/next buttons (desktop). Touch users just swipe.
 * Children are the cards; give them a fixed width and `snap-start`.
 */
export function ScrollRow({ children, className, label }: { children: React.ReactNode; className?: string; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: true, end: false });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const on = () =>
      setEdges({ start: el.scrollLeft < 8, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 8 });
    on();
    el.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => {
      el.removeEventListener("scroll", on);
      window.removeEventListener("resize", on);
    };
  }, []);
  const go = (dir: 1 | -1) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.8, behavior: "smooth" });
  const btn =
    "pointer-events-auto absolute top-1/2 z-10 hidden size-11 -translate-y-1/2 place-items-center rounded-full border border-border bg-surface text-fg shadow-pop transition-opacity hover:bg-surface-2 md:grid";
  return (
    <div className={cn("relative", className)}>
      <div
        ref={ref}
        role="list"
        aria-label={label}
        className="no-scrollbar -mx-5 flex snap-x snap-mandatory scroll-px-5 gap-3 overflow-x-auto px-5 pb-3 md:mx-0 md:scroll-px-0 md:gap-5 md:px-0"
      >
        {children}
      </div>
      <button type="button" aria-label="Scroll back" onClick={() => go(-1)} className={cn(btn, "-left-5", edges.start && "pointer-events-none opacity-0")}>
        <ChevronLeft className="size-5" strokeWidth={1.75} />
      </button>
      <button type="button" aria-label="Scroll on" onClick={() => go(1)} className={cn(btn, "-right-5", edges.end && "pointer-events-none opacity-0")}>
        <ChevronRight className="size-5" strokeWidth={1.75} />
      </button>
    </div>
  );
}
