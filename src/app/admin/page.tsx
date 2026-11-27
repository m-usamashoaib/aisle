import type { Metadata } from "next";
import { OwnerView } from "@/components/owner-view";

export const metadata: Metadata = { title: "Store owner view · Aisle" };

export default function AdminPage() {
  return <OwnerView />;
}
