"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

type Result = { ok: boolean; message?: string };

const ROLES = ["student", "teacher", "ops", "placement", "partner", "super_admin"] as const;
const email = z.email("Enter a valid email address.").max(254).transform((v) => v.trim().toLowerCase());
const name = z.string().trim().min(1, "Enter a name.").max(120);
const optionalUuid = z.uuid().optional().or(z.literal("").transform(() => undefined));

/** Turn a database error into words for the person, without leaking internals. */
function say(error: { code?: string; message: string } | null, fallback: string): Result {
  if (!error) return { ok: true };
  if (error.code === "P0001") return { ok: false, message: error.message };
  if (error.code === "42501") return { ok: false, message: "You don't have permission to do that." };
  if (error.code === "23505") return { ok: false, message: "That already exists." };
  return { ok: false, message: fallback };
}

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

const Student = z.object({
  batch: z.uuid(), email, name,
  degree: z.string().trim().max(60).optional(),
  year: z.string().trim().max(20).optional(),
  english_level: z.enum(["", "A1", "A2", "B1", "B2", "C1"]).optional(),
});

function background(d: { degree?: string; year?: string; english_level?: string }) {
  return Object.fromEntries(Object.entries({ degree: d.degree, year: d.year, english_level: d.english_level }).filter(([, v]) => v));
}

export async function addStudent(_: Result | null, form: FormData): Promise<Result> {
  await requireRole("teacher", "ops", "super_admin");
  const p = Student.safeParse(Object.fromEntries(form));
  if (!p.success) return { ok: false, message: p.error.issues[0]?.message };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("add_student_to_batch", {
    p_batch: p.data.batch, p_email: p.data.email, p_name: p.data.name, p_background: background(p.data),
  });
  const r = say(error, "The student couldn't be added.");
  if (!r.ok) return r;
  revalidatePath(`/batch/${p.data.batch}/people`);
  return { ok: true, message: data === "already" ? `${p.data.name} is already in this batch.` : `${p.data.name} added. They can sign in with ${p.data.email}.` };
}

const MAX_IMPORT = 200;

/**
 * Paste rows of "name, email, degree, year, English level" (degree onwards optional),
 * e.g. copied from the attendance sheet. A header row is skipped.
 */
export async function importStudents(_: Result | null, form: FormData): Promise<Result> {
  await requireRole("teacher", "ops", "super_admin");
  const batch = z.uuid().safeParse(form.get("batch"));
  if (!batch.success) return { ok: false, message: "Unknown batch." };
  const lines = String(form.get("rows") ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
    .filter((l, i) => !(i === 0 && /email/i.test(l)));
  if (!lines.length) return { ok: false, message: "Paste at least one row." };
  if (lines.length > MAX_IMPORT) return { ok: false, message: `Paste at most ${MAX_IMPORT} rows at a time.` };

  const supabase = await createClient();
  const added: string[] = [], already: string[] = [], problems: string[] = [];
  for (const [i, line] of lines.entries()) {
    const cells = line.split(/\t|,/).map((c) => c.trim());
    const row = Student.safeParse({ batch: batch.data, name: cells[0], email: cells[1], degree: cells[2], year: cells[3], english_level: (cells[4] ?? "").toUpperCase() });
    if (!row.success) { problems.push(`Row ${i + 1}: ${row.error.issues[0]?.message}`); continue; }
    const { data, error } = await supabase.rpc("add_student_to_batch", {
      p_batch: batch.data, p_email: row.data.email, p_name: row.data.name, p_background: background(row.data),
    });
    if (error) problems.push(`Row ${i + 1} (${row.data.email}): ${say(error, "couldn't be added").message}`);
    else if (data === "already") already.push(row.data.email);
    else added.push(row.data.email);
  }
  revalidatePath(`/batch/${batch.data}/people`);
  const summary = [`${added.length} added`, already.length ? `${already.length} already in the batch` : "", problems.length ? `${problems.length} not added` : ""].filter(Boolean).join(", ");
  return { ok: problems.length === 0, message: `${summary}.${problems.length ? " " + problems.slice(0, 10).join(" · ") : ""}` };
}

export async function endEnrolment(_: Result | null, form: FormData): Promise<Result> {
  await requireRole("teacher", "ops", "super_admin");
  const p = z.object({ enrolment: z.uuid(), batch: z.uuid(), status: z.enum(["completed", "dropped"]) }).safeParse(Object.fromEntries(form));
  if (!p.success) return { ok: false, message: "Unknown enrolment." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("end_enrolment", { p_enrolment: p.data.enrolment, p_status: p.data.status });
  const r = say(error, "That couldn't be saved.");
  if (r.ok) revalidatePath(`/batch/${p.data.batch}/people`);
  return r.ok ? { ok: true, message: p.data.status === "completed" ? "Marked as completed." : "Removed from the batch." } : r;
}

export async function setTeacher(_: Result | null, form: FormData): Promise<Result> {
  await requireRole("ops", "super_admin");
  const p = z.object({ batch: z.uuid(), teacher: z.uuid("Choose a teacher."), on: z.enum(["1", "0"]) }).safeParse(Object.fromEntries(form));
  if (!p.success) return { ok: false, message: p.error.issues[0]?.message };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_batch_teacher", { p_batch: p.data.batch, p_teacher: p.data.teacher, p_on: p.data.on === "1" });
  const r = say(error, "That couldn't be saved.");
  if (r.ok) revalidatePath(`/batch/${p.data.batch}/people`);
  return r.ok ? { ok: true, message: p.data.on === "1" ? "Teacher assigned." : "Teacher removed from this batch." } : r;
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
