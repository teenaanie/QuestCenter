import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import type { Me } from "@/lib/session";

/** A partner user's level: admin edits their organisation, viewer only reads. */
export const myPartnerLevel = cache(async (profileId: string): Promise<"admin" | "viewer" | null> => {
  const supabase = await createClient();
  const { data } = await supabase.from("profile").select("partner_level").eq("id", profileId).maybeSingle();
  return (data?.partner_level as "admin" | "viewer" | null) ?? null;
});

export function isStaff(me: Me) {
  return me.role === "ops" || me.role === "super_admin";
}

/** May this person change this partner's details, contacts, teachers and batches? (The database checks too.) */
export async function managesPartner(me: Me, partnerId: string) {
  if (isStaff(me)) return true;
  return me.role === "partner" && me.partnerId === partnerId && (await myPartnerLevel(me.profileId)) === "admin";
}
