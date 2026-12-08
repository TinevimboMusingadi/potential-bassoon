import Link from "next/link";
import type * as React from "react";
import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";

export function SectionHeading({
  eyebrow,
  title,
  href,
  hrefLabel = "View all",
  className,
  children,
}: {
  eyebrow?: string;
  title: React.ReactNode;
  href?: string;
  hrefLabel?: string;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className={cn("mb-6 flex items-end justify-between gap-6 md:mb-8", className)}>
      <div>
        {eyebrow && <p className="eyebrow mb-2">{eyebrow}</p>}
        <h2 className="text-[26px] font-semibold leading-[1.1] tracking-[-0.03em] text-fg md:text-[32px]">{title}</h2>
      </div>
      {children}
      {href && (
        <Link href={href} className="group inline-flex shrink-0 items-center gap-1.5 text-sm text-muted hover:text-fg">
          {hrefLabel}
          <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
        </Link>
      )}
    </div>
  );
}
