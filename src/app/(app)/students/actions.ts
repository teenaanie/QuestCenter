"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { say, email, type Result } from "@/lib/forms";

/**
 * Someone signed in with an email TQC didn't add (often a personal Gmail).
 * Ops links it to the person's existing profile as a second sign-in email.
 */
export async function addSignInEmail(_: Result | null, form: FormData): Promise<Result> {
  await requireRole("ops", "super_admin");
  const p = z.object({ extra: email, main: email }).safeParse(Object.fromEntries(form));
  if (!p.success) return { ok: false, message: p.error.issues[0]?.message };
  const supabase = await createClient();
  const { data: person } = await supabase.from("profile").select("id, full_name").ilike("email", p.data.main).maybeSingle();
  if (!person) return { ok: false, message: `No one in TheQuestConnect uses ${p.data.main}. Add them to a batch first.` };
  const { error } = await supabase.rpc("add_sign_in_email", { p_profile: person.id, p_email: p.data.extra });
  const r = say(error, "That couldn't be saved.");
  if (!r.ok) return r;
  revalidatePath("/students");
  revalidatePath("/ops");
  return { ok: true, message: `${p.data.extra} now signs in as ${person.full_name}.` };
}

/** Move a student to another batch, possibly at another partner (TQC only). */
export async function transferStudent(_: Result | null, form: FormData): Promise<Result> {
  await requireRole("ops", "super_admin");
  const p = z.object({ enrolment: z.uuid(), to: z.uuid("Choose a batch."), reason: z.string().trim().min(3, "Give a short reason.").max(300) })
    .safeParse(Object.fromEntries(form));
  if (!p.success) return { ok: false, message: p.error.issues[0]?.message };
  const supabase = await createClient();
  const { error } = await supabase.rpc("transfer_student", { p_enrolment: p.data.enrolment, p_to_batch: p.data.to, p_reason: p.data.reason });
  const r = say(error, "That couldn't be saved.");
  if (!r.ok) return r;
  revalidatePath("/students");
  return { ok: true, message: "Moved. Their history in the old batch is kept." };
}
