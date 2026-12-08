"use client";
import { Briefcase, Footprints, Gem, Package, Shirt, Watch } from "lucide-react";
import Image from "next/image";
import { useState } from "react";
import { cn } from "@/lib/utils";

function iconFor(category?: string) {
  const c = (category ?? "").toLowerCase();
  if (/watch|time/.test(c)) return Watch;
  if (/shoe|sneaker|boot|kick|loafer/.test(c)) return Footprints;
  if (/bag|belt|wallet|leather|tote/.test(c)) return Briefcase;
  if (/dress|gown|occasion|jewel/.test(c)) return Gem;
  if (/suit|blazer|shirt|trouser|jacket|tailor/.test(c)) return Shirt;
  return Package;
}

/**
 * Studio-backdrop image frame. Falls back to a premium placeholder when the image
 * is missing (data still generating) or fails to load.
 */
export function MediaFrame({
  src,
  alt,
  category,
  tint,
  label,
  sizes,
  priority,
  className,
  imgClassName,
}: {
  src?: string;
  alt: string;
  category?: string;
  tint?: string;
  label?: string;
  sizes: string;
  priority?: boolean;
  className?: string;
  imgClassName?: string;
}) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const show = !!src && !failed;
  const Icon = iconFor(category);
  return (
    <div className={cn("studio relative isolate overflow-hidden", className)}>
      {tint && (
        <div
          aria-hidden
          className="absolute inset-0 -z-10 opacity-[0.16]"
          style={{ background: `radial-gradient(90% 70% at 50% 110%, ${tint}, transparent 70%)` }}
        />
      )}
      {!show || !loaded ? (
        <div aria-hidden={show} className="absolute inset-0 flex flex-col items-center justify-center gap-3">
          <Icon className="size-[22%] max-h-16 max-w-16 text-fg opacity-[0.13]" strokeWidth={1} />
          {!show && label && (
            <span className="max-w-[80%] text-center font-display text-lg leading-tight text-fg opacity-40">
              {label}
            </span>
          )}
        </div>
      ) : null}
      {show && (
        <Image
          src={src}
          alt={alt}
          fill
          sizes={sizes}
          priority={priority}
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          className={cn(
            "object-cover transition-[opacity,transform] duration-500 ease-[var(--ease-out)]",
            loaded ? "opacity-100" : "opacity-0",
            imgClassName,
          )}
        />
      )}
    </div>
  );
}
