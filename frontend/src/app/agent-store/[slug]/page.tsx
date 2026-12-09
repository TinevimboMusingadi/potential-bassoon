import type { Metadata } from "next";
import { AgentDetail } from "@/components/agentstore/AgentDetail";

type Props = { params: Promise<{ slug: string }> };

export const metadata: Metadata = { title: "AI Agent Store" };

export default async function AgentStoreDetailPage({ params }: Props) {
  const { slug } = await params;
  return <AgentDetail slug={slug} />;
}
