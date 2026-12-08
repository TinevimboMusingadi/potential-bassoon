import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-[60dvh] max-w-[640px] flex-col items-center justify-center px-5 text-center">
      <p className="eyebrow">404</p>
      <h1 className="mt-4 font-display text-[48px] text-fg md:text-[64px]">Not on the rails.</h1>
      <p className="mt-3 text-muted">That shop or piece isn&rsquo;t in the market, or it sold out.</p>
      <Button asChild className="mt-8">
        <Link href="/">Back to the market</Link>
      </Button>
    </div>
  );
}
