"use client";
import { Menu } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Sheet, SheetClose, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { ThemeCycleButton, ThemeToggle } from "./ThemeToggle";
import { WalletPill } from "./WalletPill";
import { Wordmark } from "./Wordmark";

const NAV = [
  { href: "/#shops", label: "Shops", id: "nav-shops" },
  { href: "/#trending", label: "Trending", id: "nav-trending" },
  { href: "/agent", label: "Your agent", id: "nav-agent" },
  { href: "/settings", label: "Settings", id: "nav-settings" },
];

export function SiteHeader() {
  const pathname = usePathname();
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-[color-mix(in_oklab,var(--bg)_94%,transparent)]">
      <div className="mx-auto flex h-16 max-w-[1280px] items-center gap-6 px-5 md:px-8">
        <Wordmark />
        <nav aria-label="Primary" className="hidden items-center gap-1 md:flex">
          {NAV.map((n) => {
            const active = !n.href.includes("#") && pathname.startsWith(n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                data-agent-id={n.id}
                className={cn(
                  "rounded-full px-3 py-1.5 text-sm transition-colors",
                  active ? "text-fg" : "text-muted hover:text-fg",
                )}
              >
                {n.label}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <WalletPill />
          <ThemeToggle className="hidden md:inline-flex" />
          <ThemeCycleButton className="md:hidden" />
          <Sheet>
            <SheetTrigger
              aria-label="Open menu"
              data-agent-id="nav-menu"
              className="inline-flex size-9 items-center justify-center rounded-full border border-border bg-surface text-fg md:hidden"
            >
              <Menu className="size-4" strokeWidth={1.75} />
            </SheetTrigger>
            <SheetContent title="Menu">
              <nav aria-label="Mobile" className="flex flex-col px-3 py-2">
                {NAV.map((n) => (
                  <SheetClose asChild key={n.href}>
                    <Link
                      href={n.href}
                      data-agent-id={`${n.id}-mobile`}
                      className="rounded-xl px-3 py-3 font-display text-[28px] text-fg hover:bg-surface-2"
                    >
                      {n.label}
                    </Link>
                  </SheetClose>
                ))}
              </nav>
              <div className="mt-auto border-t border-border px-6 py-5">
                <p className="eyebrow mb-3">Appearance</p>
                <ThemeToggle size="lg" className="w-full justify-between" />
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
}
