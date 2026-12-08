import Link from "next/link";
import { cn } from "@/lib/utils";
import { Orb } from "@/visuals/Orb";

export function Wordmark({ className }: { className?: string }) {
  return (
    <Link
      href="/"
      aria-label="musika AI, home"
      data-agent-id="nav-home"
      className={cn("group inline-flex items-center gap-2 rounded-full", className)}
    >
      <Orb size={14} still className="transition-transform duration-300 group-hover:scale-110" />
      <span className="text-[19px] font-semibold leading-none tracking-[-0.045em] text-fg">
        musika
        <sup className="text-glow ml-[2px] align-super text-[10px] font-bold tracking-[0.02em]">AI</sup>
      </span>
    </Link>
  );
}
