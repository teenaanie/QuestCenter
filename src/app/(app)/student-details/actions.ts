"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getMe } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { address, checkbox, first, optText, phone, say, type Result, stillUnchanged } from "@/lib/forms";

const LEVELS = ["A1", "A2", "B1", "B2", "C1"] as const;
const DEVICES = ["own_smartphone", "shared_phone", "laptop", "computer_lab"] as const;
const LINKS = ["wifi", "mobile_data", "patchy"] as const;
const optEnum = <T extends readonly [string, ...string[]]>(v: T) =>
  z.enum(v).optional().or(z.literal("").transform(() => undefined)).transform((x) => x ?? null);

const Details = z.object({
  student: z.uuid(),
  phone,
  date_of_birth: z.string().optional().transform((v) => v || null)
    .refine((v) => v === null || (/^\d{4}-\d{2}-\d{2}$/.test(v) && v >= "1950-01-01" && v <= new Date().toISOString().slice(0, 10)),
      "Enter a real date of birth."),
  guardian_name: optText(120),
  guardian_phone: phone,
  ...address,
  degree: optText(80),
  stream: optText(80),
  year_of_study: optText(40),
  college: optText(120),
  prior_skills: optText(500),
  english_level: optEnum(LEVELS),
  goals: optText(500),
  device: optEnum(DEVICES),
  connectivity: optEnum(LINKS),
});

/** Save a student's optional details: by the student themselves, or by staff who can edit them. */
export async function saveStudentDetails(_prev: Result | null, form: FormData): Promise<Result> {
  const me = await getMe();
  if (!me || me === "uninvited") return { ok: false, message: "Please sign in again." };
  const p = Details.safeParse(Object.fromEntries(form));
  if (!p.success) return first(p.error);
  const { student, ...details } = p.data;
  const supabase = await createClient();
  const fresh = await stillUnchanged(supabase, "student", student, String(form.get("seen_at") ?? ""));
  if (!fresh.ok) return fresh;
  const { error } = await supabase.rpc("save_student_details", { p_student: student, p_details: details });
  if (error) return say(error, "Your details could not be saved. Try again.");
  revalidatePath("/student/profile");
  revalidatePath(`/students/${student}/details`);
  return { ok: true, message: "Saved." };
}

const Consent = z.object({ student: z.uuid(), recorded: checkbox });

/** Staff record (or clear) that a parent or guardian has consented, for students under 18. */
export async function recordParentConsent(_prev: Result | null, form: FormData): Promise<Result> {
  const p = Consent.safeParse(Object.fromEntries(form));
  if (!p.success) return first(p.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("record_parent_consent", { p_student: p.data.student, p_recorded: p.data.recorded });
  if (error) return say(error, "Could not record the consent. Try again.");
  revalidatePath(`/students/${p.data.student}/details`);
  return { ok: true, message: p.data.recorded ? "Parent consent recorded." : "Parent consent cleared." };
}
