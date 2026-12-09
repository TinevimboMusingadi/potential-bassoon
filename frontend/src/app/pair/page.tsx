import type { Metadata } from "next";
import { PairClient } from "./PairClient";

export const metadata: Metadata = { title: "Pair a screen" };

type Props = { searchParams: Promise<{ as?: string; code?: string }> };

export default async function PairPage({ searchParams }: Props) {
  const sp = await searchParams;
  const as = sp.as === "phone" ? "phone" : "stage";
  const code = (sp.code ?? "").replace(/\D/g, "").slice(0, 6);
  return <PairClient as={as} code={code.length === 6 ? code : undefined} />;
}
