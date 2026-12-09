import type { Metadata } from "next";
import { StoreView } from "@/components/agentstore/StoreView";

export const metadata: Metadata = {
  title: "AI Agent Store",
  description: "AI agents built by Zimbabwean developers, paid for in AIT.",
};

export default function AgentStorePage() {
  return <StoreView />;
}
