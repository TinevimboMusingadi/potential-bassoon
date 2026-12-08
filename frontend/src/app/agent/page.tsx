import type { Metadata } from "next";
import { api } from "@/api";
import { AgentExperience, type InitialProduct } from "@/components/agent/AgentExperience";

export const metadata: Metadata = { title: "Your agent" };

type Props = { searchParams: Promise<{ product?: string; shop?: string; size?: string }> };

/** The customer agent: one conversation, chat ⇄ voice (PLAN-PRODUCT §4.1). */
export default async function AgentPage({ searchParams }: Props) {
  const { product: productId, size } = await searchParams;
  const product = productId ? await api.getProduct(productId).catch(() => null) : null;
  const initial: InitialProduct = product ? { id: product.id, title: product.title, size: size || undefined } : null;
  return (
    <div data-agent-screen>
      {/* The agent is an app screen: no marketing footer under the composer. */}
      <style>{"body:has([data-agent-screen]) footer{display:none}"}</style>
      <AgentExperience initialProduct={initial} />
    </div>
  );
}
