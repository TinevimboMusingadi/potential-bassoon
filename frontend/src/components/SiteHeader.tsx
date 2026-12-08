"use client";
import { LogIn, LogOut, Menu } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { isMockApi } from "@/api/config";
import { logout, useSession } from "@/realtime/session";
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

/** Real mode: who's signed in + sign out (or a Sign in link). Hidden in mock mode. */
function Account({ mobile }: { mobile?: boolean }) {
  const { session, status } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  if (isMockApi || status === "unknown") return null;
  if (!session) {
    if (pathname.startsWith("/login")) return null;
    return (
      <Link
        href={`/login?next=${encodeURIComponent(pathname)}`}
        data-agent-id={mobile ? "nav-sign-in-mobile" : "nav-sign-in"}
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full text-sm text-muted hover:text-fg",
          mobile ? "px-3 py-3 font-display text-[28px] text-fg" : "h-9 px-3",
        )}
      >
        {!mobile && <LogIn className="size-4" strokeWidth={1.75} />} Sign in
      </Link>
    );
  }
  const name = session.shop?.name ?? (session.user.name || session.user.phone);
  const out = () => {
    logout();
    router.push("/login");
  };
  if (mobile)
    return (
      <div className="flex items-center justify-between px-3 py-3">
        <span className="truncate text-[15px] text-fg">{name}</span>
        <button type="button" onClick={out} className="inline-flex items-center gap-1.5 text-[14px] text-muted hover:text-fg" data-agent-id="nav-sign-out-mobile">
          <LogOut className="size-4" /> Sign out
        </button>
      </div>
    );
  return (
    <div className="hidden h-9 items-center gap-1 rounded-full border border-border bg-surface pl-1 pr-1 text-[13px] lg:inline-flex" data-agent-id="account">
      <span aria-hidden className="grid size-7 place-items-center rounded-full bg-surface-2 text-[11px] font-semibold uppercase text-fg">
        {name.replace(/[^\p{L}\p{N}]/gu, "").slice(0, 1) || "·"}
      </span>
      <span className="max-w-[120px] truncate px-1 text-fg" title={session.user.phone}>
        {name}
      </span>
      <button
        type="button"
        onClick={out}
        aria-label="Sign out"
        title="Sign out"
        data-agent-id="nav-sign-out"
        className="grid size-7 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-fg"
      >
        <LogOut className="size-3.5" />
      </button>
    </div>
  );
}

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
          <Account />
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
              <div className="border-t border-border px-3">
                <Account mobile />
              </div>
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
