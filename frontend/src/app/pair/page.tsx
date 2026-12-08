import type { Metadata } from "next";
import { PairClient } from "./PairClient";

export const metadata: Metadata = { title: "Pair a screen" };

type Props = { searchParams: Promise<{ as?: string }> };

export default async function PairPage({ searchParams }: Props) {
  const as = (await searchParams).as === "phone" ? "phone" : "stage";
  return <PairClient as={as} />;
}
