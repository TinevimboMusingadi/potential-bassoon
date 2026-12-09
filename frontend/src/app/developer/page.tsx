import type { Metadata } from "next";
import { DeveloperConsole } from "@/components/agentstore/DeveloperConsole";

export const metadata: Metadata = { title: "Developer console" };

export default function DeveloperPage() {
  return <DeveloperConsole />;
}
