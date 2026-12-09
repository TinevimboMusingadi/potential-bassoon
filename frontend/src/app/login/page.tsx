import type { Metadata } from "next";
import { api } from "@/api";
import { GrainGradient } from "@/components/brand/GrainGradient";
import { LoginForm } from "./LoginForm";

export const metadata: Metadata = { title: "Sign in" };

type Props = { searchParams: Promise<{ next?: string; as?: string }> };

/** Sign in: customer (phone + PIN → POST /auth/login) or shop owner (shop + PIN → POST /owner/login). */
export default async function LoginPage({ searchParams }: Props) {
  const { next, as } = await searchParams;
  const shops = await api.getShops().catch(() => []);
  return (
    <div className="relative isolate -mt-[var(--header-h)] overflow-hidden pt-[var(--header-h)]">
      <GrainGradient intensity="soft" className="-z-10" />
      <LoginForm
        next={next && next.startsWith("/") && !next.startsWith("//") ? next : null}
        initialTab={as === "owner" ? "owner" : "customer"}
        shops={shops.map((s) => ({ slug: s.slug, name: s.name, agent_name: s.agent_name, logo_url: s.logo_url }))}
      />
    </div>
  );
}
