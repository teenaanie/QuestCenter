"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { say, first, phone, optText, address, type Result } from "@/lib/forms";

const MyProfile = z.object({ phone, qualification: optText(200), ...address });

/** "My profile": anyone except a student updates their own phone, address and (teachers) qualification. */
export async function saveMyProfile(_: Result | null, form: FormData): Promise<Result> {
  await requireRole("teacher", "partner", "placement", "ops", "super_admin");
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
  revalidatePath("/profile");
  revalidatePath("/teachers");
  return { ok: true, message: "Your profile is saved." };
}
