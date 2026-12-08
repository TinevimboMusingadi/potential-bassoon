import type { Metadata } from "next";
import { ExchangeView } from "@/components/commerce/ExchangeView";

export const metadata: Metadata = { title: "Exchange" };

type Props = { searchParams: Promise<{ from?: string }> };

export default async function ExchangePage({ searchParams }: Props) {
  const { from } = await searchParams;
  return <ExchangeView source={from === "shop" ? "shop" : "customer"} />;
}
