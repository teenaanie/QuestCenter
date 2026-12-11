import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/lib/session";
import { PartnerPage } from "../partner-page";

export const metadata: Metadata = { title: "Partner" };
export const instant = false;

export default async function AdminPartnerPage({ params }: PageProps<"/admin/partners/[id]">) {
  const me = await requireRole("ops", "super_admin");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  return <PartnerPage me={me} partnerId={id} backHref="/admin/partners" />;
}
