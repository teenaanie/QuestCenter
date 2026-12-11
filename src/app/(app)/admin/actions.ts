"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

import { say, ROLES, email, name, optionalUuid, type Result } from "@/lib/forms";

const Partner = z.object({ name: z.string().trim().min(2, "Name must be at least 2 characters.").max(120), kind: z.enum(["nonprofit", "college", "tqc"]) });

export async function addPartner(_: Result | null, form: FormData): Promise<Result> {
  await requireRole("ops", "super_admin");
  const p = Partner.safeParse(Object.fromEntries(form));
  if (!p.success) return { ok: false, message: p.error.issues[0]?.message };
  const supabase = await createClient();
  if (p.data.kind === "tqc") return { ok: false, message: "Choose non-profit or college." };
  const { error } = await supabase.rpc("save_partner", {
    p_partner: null, p_name: p.data.name, p_kind: p.data.kind, p_address_line: null, p_city: null, p_state: null, p_pin: null,
  } as never);
  const r = say(error, "The partner couldn't be added.");
  if (r.ok) { revalidatePath("/admin"); return { ok: true, message: `${p.data.name} added.` }; }
  return r;
}

const Batch = z.object({
  name: z.string().trim().min(2, "Give the batch a name.").max(120),
  partner: z.uuid("Choose a partner."),
  programme: z.uuid("Choose a programme."),
  starts_on: z.iso.date("Choose a start date."),
  ends_on: z.iso.date("Choose an end date."),
  cadence: z.enum(["weekly", "monthly"]),
  classroom: z.string().trim().regex(/^\d{6,20}$/, "The Classroom ID is the number in the class link.").optional().or(z.literal("")),
}).refine((b) => b.ends_on > b.starts_on, { message: "The end date must be after the start date." });

export async function addBatch(_: Result | null, form: FormData): Promise<Result> {
  await requireRole("ops", "super_admin");
  const p = Batch.safeParse(Object.fromEntries(form));
  if (!p.success) return { ok: false, message: p.error.issues[0]?.message };
  const supabase = await createClient();
  // A Classroom class link is /c/ followed by the course id in base64.
  const classroomUrl = p.data.classroom
    ? `https://classroom.google.com/c/${Buffer.from(p.data.classroom).toString("base64").replace(/=+$/, "")}`
    : null;
  const { error } = await supabase.rpc("save_batch", {
    p_batch: null, p_partner: p.data.partner, p_programme: p.data.programme, p_name: p.data.name,
    p_starts: p.data.starts_on, p_ends: p.data.ends_on, p_cadence: p.data.cadence, p_classroom_url: classroomUrl, p_slots: null,
  } as never);
  const r = say(error, "The batch couldn't be added.");
  if (r.ok) { revalidatePath("/admin"); revalidatePath("/ops"); return { ok: true, message: `${p.data.name} added. Open it to add a teacher and students.` }; }
  return r;
}

const Invite = z.object({ email, name, role: z.enum(ROLES), partner: optionalUuid })
  .refine((v) => v.role !== "partner" || v.partner, { message: "Choose the organisation for a partner user." });

export async function invitePerson(_: Result | null, form: FormData): Promise<Result> {
  await requireRole("ops", "super_admin");
  const p = Invite.safeParse(Object.fromEntries(form));
  if (!p.success) return { ok: false, message: p.error.issues[0]?.message };
  const supabase = await createClient();
  const { error } = await supabase.rpc("invite_person", {
    p_email: p.data.email, p_name: p.data.name, p_role: p.data.role, p_partner: p.data.role === "partner" ? p.data.partner ?? null : null,
  } as never);
  const r = say(error, "That person couldn't be added.");
  if (r.ok) {
    revalidatePath("/admin");
    return { ok: true, message: `${p.data.name} can now sign in with Google or an email link using ${p.data.email}.` };
  }
  return r;
}

const Update = z.object({
  profile: z.uuid(), name, role: z.enum(ROLES), partner: optionalUuid, active: z.enum(["on"]).optional(),
});

export async function updatePerson(_: Result | null, form: FormData): Promise<Result> {
  await requireRole("ops", "super_admin");
  const p = Update.safeParse(Object.fromEntries(form));
  if (!p.success) return { ok: false, message: p.error.issues[0]?.message };
  const supabase = await createClient();
  const { error } = await supabase.rpc("update_person", {
    p_profile: p.data.profile, p_name: p.data.name, p_role: p.data.role,
    p_partner: p.data.role === "partner" ? p.data.partner ?? null : null, p_active: p.data.active === "on",
  } as never);
  const r = say(error, "The change couldn't be saved.");
  if (r.ok) { revalidatePath("/admin"); return { ok: true, message: "Saved." }; }
  return r;
}

const Setting = z.object({
  key: z.string().regex(/^[a-z0-9_.]{2,60}$/),
  kind: z.enum(["number", "url", "model"]),
  value: z.string().trim().min(1, "Enter a value.").max(300),
});

/** Change one setting. The database checks the key, the range and who may change it. */
export async function saveSetting(_: Result | null, form: FormData): Promise<Result> {
  await requireRole("ops", "super_admin");
  const p = Setting.safeParse(Object.fromEntries(form));
  if (!p.success) return { ok: false, message: p.error.issues[0]?.message };
  let value: number | string = p.data.value;
  if (p.data.kind === "number") {
    value = Number(p.data.value);
    if (!Number.isFinite(value)) return { ok: false, message: "Enter a number." };
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("update_setting", { p_key: p.data.key, p_value: value });
  const r = say(error, "The setting couldn't be saved.");
  if (r.ok) { revalidatePath("/admin/settings"); return { ok: true, message: "Saved." }; }
  return r;
}
