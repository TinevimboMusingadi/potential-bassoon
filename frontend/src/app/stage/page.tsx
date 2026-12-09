import type { Metadata } from "next";
import { StageClient } from "./StageClient";

export const metadata: Metadata = { title: "Stage" };

export default function StagePage() {
  return <StageClient />;
}
