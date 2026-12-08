import Image from "next/image";
import { cn } from "@/lib/utils";
import { Orb } from "@/visuals/Orb";

/** Small "Tendai · Head Tailor Agent" chip with avatar (or a tinted orb while avatars generate). */
export function AgentChip({
  name,
  title,
  avatar,
  tint,
  className,
  tone = "surface",
}: {
  name: string;
  title?: string;
  avatar?: string;
  tint: string;
  className?: string;
  tone?: "surface" | "glass";
}) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-2 rounded-full border py-1 pl-1 pr-3 text-xs",
        tone === "glass" ? "glass border-[color-mix(in_oklab,var(--border)_60%,transparent)]" : "border-border bg-surface",
        className,
      )}
    >
      {avatar ? (
        <span className="relative size-6 shrink-0 overflow-hidden rounded-full" style={{ boxShadow: `0 0 0 1.5px ${tint}` }}>
          <Image src={avatar} alt="" fill sizes="24px" className="object-cover" />
        </span>
      ) : (
        <Orb size={24} tint={tint} still />
      )}
      <span className="truncate font-medium text-fg">{name}</span>
      {title && <span className="hidden truncate text-muted sm:inline">· {title}</span>}
    </span>
  );
}
