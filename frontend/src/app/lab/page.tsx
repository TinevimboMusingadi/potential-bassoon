import type { Metadata } from "next";
import { LabClient } from "./LabClient";

export const metadata: Metadata = { title: "Lab · living visuals" };

/** /lab: playground + visual QA surface for the living visuals (PLAN-PRODUCT §3). Not linked from the header. */
export default function LabPage() {
  return <LabClient />;
}
