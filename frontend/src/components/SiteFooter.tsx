import Link from "next/link";
import { Wordmark } from "./Wordmark";

export function SiteFooter() {
  return (
    <footer className="mt-24 border-t border-border">
      <div className="mx-auto flex max-w-[1280px] flex-col gap-6 px-5 pb-32 pt-10 md:flex-row md:items-center md:justify-between md:px-8">
        <div className="flex flex-col gap-2">
          <Wordmark />
          <p className="text-sm text-muted">The marketplace where your agent does the haggling.</p>
        </div>
        <nav aria-label="Footer" className="flex gap-6 text-sm text-muted">
          <Link className="hover:text-fg" href="/settings">
            Settings
          </Link>
          <Link className="hover:text-fg" href="/design">
            Design system
          </Link>
          <span>Made in Harare</span>
        </nav>
      </div>
    </footer>
  );
}
