import type { Metadata } from "next";
import { requireRole } from "@/lib/session";
import { PartnerPage } from "../../admin/partners/partner-page";

export const metadata: Metadata = { title: "Our organisation" };
export const instant = false;

export default async function OurOrganisationPage() {
  const me = await requireRole("partner");
  return <PartnerPage me={me} partnerId={me.partnerId!} />;
}
