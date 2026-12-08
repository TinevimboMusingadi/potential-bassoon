"use client";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { useSettings } from "@/stores/settings";
import { MediaFrame } from "./MediaFrame";

export function Gallery({
  images,
  thumb,
  title,
  category,
  tint,
}: {
  images: string[];
  thumb?: string;
  title: string;
  category?: string;
  tint?: string;
}) {
  const lowData = useSettings((s) => s.lowData);
  const [active, setActive] = useState(0);
  const list = images.length ? images : [""];
  const src = lowData && active === 0 && thumb ? thumb : list[active];
  return (
    <div className="flex flex-col gap-3">
      <MediaFrame
        key={src}
        src={src}
        alt={title}
        category={category}
        tint={tint}
        label={src ? undefined : "Photography coming soon"}
        sizes="(min-width: 1024px) 640px, 100vw"
        priority
        className="aspect-[4/5] md:rounded-[var(--radius-card)]"
      />
      {list.length > 1 && (
        <div className="flex gap-2 px-5 md:px-0">
          {list.map((img, i) => (
            <button
              key={img}
              type="button"
              onClick={() => setActive(i)}
              aria-label={`Image ${i + 1}`}
              aria-current={i === active}
              data-agent-id={`gallery-${i}`}
              className={cn(
                "w-16 overflow-hidden rounded-lg border transition-colors",
                i === active ? "border-fg" : "border-border hover:border-border-strong",
              )}
            >
              <MediaFrame src={img} alt="" sizes="64px" className="aspect-[4/5]" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
