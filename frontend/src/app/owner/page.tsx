import type { Metadata } from "next";
import { OwnerDashboard, type OwnerTab } from "@/components/owner/OwnerDashboard";

export const metadata: Metadata = { title: "Shop owner" };

const TABS: OwnerTab[] = ["live", "orders", "studio", "earnings"];
type Props = { searchParams: Promise<{ tab?: string }> };

export default async function OwnerPage({ searchParams }: Props) {
  const { tab } = await searchParams;
  // INTEGRATION: pass liveSlot={<NegotiationTheatre readOnly room="shop:..." />} once src/visuals ships it.
  return <OwnerDashboard initialTab={TABS.includes(tab as OwnerTab) ? (tab as OwnerTab) : "orders"} />;
}
