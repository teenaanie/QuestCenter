"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { say, first, phone, optText, address, type Result } from "@/lib/forms";
import { mapsLink, webLink } from "@/lib/links";

const MyProfile = z.object({ phone, qualification: optText(200), ...address, maps_link: mapsLink });

/** "My profile": anyone except a student updates their own phone, address and (teachers) qualification. */
export async function saveMyProfile(_: Result | null, form: FormData): Promise<Result> {
  const me = await requireRole("teacher", "partner", "placement", "ops", "super_admin");
  const p = MyProfile.safeParse(Object.fromEntries(form));
  if (!p.success) return first(p.error);
  const d = p.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_my_profile", {
    p_phone: d.phone ?? null, p_qualification: d.qualification, p_address_line: d.address_line,
    p_city: d.city, p_state: d.state, p_pin: d.pin,
  } as never);
  const r = say(error, "Your profile couldn't be saved.");
  if (!r.ok) return r;
  const m = await supabase.rpc("set_staff_maps", { p_profile: me.profileId, p_maps: d.maps_link } as never);
  if (m.error) return say(m.error, "Saved, but the Maps link wasn't.");
  revalidatePath("/profile");
  revalidatePath("/teachers");
  return { ok: true, message: "Your profile is saved." };
}

const MyOrg = z.object({ about: optText(1000), website: webLink, maps_link: mapsLink });

/** A partner admin's About, website and Maps link, from My profile. The database checks they manage the partner. */
export async function saveMyOrganisation(_: Result | null, form: FormData): Promise<Result> {
  const me = await requireRole("partner");
  if (!me.partnerId) return { ok: false, message: "You're not linked to an organisation." };
  const p = MyOrg.safeParse(Object.fromEntries(form));
  if (!p.success) return first(p.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_partner_links", {
    p_partner: me.partnerId, p_about: p.data.about ?? null, p_website: p.data.website ?? null, p_maps: p.data.maps_link,
  } as never);
  const r = say(error, "The organisation details couldn't be saved.");
  if (!r.ok) return r;
  revalidatePath("/profile");
  revalidatePath("/partner/organisation");
  return { ok: true, message: "Organisation details saved." };
}
