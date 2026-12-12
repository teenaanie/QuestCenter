"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { say, first, email, name, type Result } from "@/lib/forms";

/**
 * Students in a batch: teachers of the batch, ops, founders and the batch's
 * partner admins (migration 0010). The database checks who may on every call.
 */

const WHO = ["teacher", "ops", "super_admin", "partner"] as const;

const Student = z.object({
  batch: z.uuid(), email, name,
  degree: z.string().trim().max(60).optional(),
  year: z.string().trim().max(20).optional(),
  english_level: z.enum(["", "A1", "A2", "B1", "B2", "C1"], {
    error: "English level must be A1, A2, B1, B2 or C1, or left blank.",
  }).optional(),
  move: z.enum(["on"]).optional(),
});

function background(d: { degree?: string; year?: string; english_level?: string }) {
  return Object.fromEntries(Object.entries({ degree: d.degree, year: d.year, english_level: d.english_level }).filter(([, v]) => v));
}

function done(batch: string) {
  revalidatePath(`/batch/${batch}/people`);
  revalidatePath(`/batch/${batch}`);
}

export async function addStudentToBatch(_: Result | null, form: FormData): Promise<Result> {
  const me = await requireRole(...WHO);
  const p = Student.safeParse(Object.fromEntries(form));
  if (!p.success) return first(p.error);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("add_student_to_batch", {
    p_batch: p.data.batch, p_email: p.data.email, p_name: p.data.name, p_background: background(p.data),
  });
  // Already in another batch: ops and founders can move them here in the same step.
  if (error && p.data.move && (me.role === "ops" || me.role === "super_admin") && / is already in /.test(error.message)) {
    return moveHere(supabase, p.data.email, p.data.name, p.data.batch);
  }
  const r = say(error, "The student couldn't be added.");
  if (!r.ok) return r;
  done(p.data.batch);
  return {
    ok: true,
    message: data === "already" ? `${p.data.name} is already in this batch, so nothing changed.`
      : data === "already_pending" ? `${p.data.name} has already asked to join this batch. Approve them under join requests.`
      : `${p.data.name} added. They can sign in with ${p.data.email}.`,
  };
}

async function moveHere(supabase: Awaited<ReturnType<typeof createClient>>, email: string, name: string, batch: string): Promise<Result> {
  const { data: person } = await supabase.from("profile").select("id").ilike("email", email).maybeSingle();
  const { data: place } = person
    ? await supabase.from("enrolment").select("id, batch:batch_id(name)").eq("student_id", person.id).eq("status", "active").maybeSingle()
    : { data: null };
  if (!place) return { ok: false, message: `${name} is in another batch that you can't see. Move them from the Students page.` };
  const from = (place.batch as unknown as { name: string } | null)?.name ?? "their old batch";
  const { error } = await supabase.rpc("transfer_student", { p_enrolment: place.id, p_to_batch: batch, p_reason: "Moved here when added to this batch" });
  const r = say(error, `${name} couldn't be moved.`);
  if (!r.ok) return r;
  done(batch);
  return { ok: true, message: `${name} moved here from "${from}".` };
}

const MAX_IMPORT = 200;

/** Paste rows of "name, email, degree, year, English level" (degree onwards optional). A header row is skipped. */
export async function importStudentsToBatch(_: Result | null, form: FormData): Promise<Result> {
  await requireRole(...WHO);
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
    else if (data === "already" || data === "already_pending") already.push(row.data.email);
    else added.push(row.data.email);
  }
  done(batch.data);
  const summary = [`${added.length} added`, already.length ? `${already.length} already in the batch` : "", problems.length ? `${problems.length} not added` : ""].filter(Boolean).join(", ");
  return { ok: problems.length === 0, message: `${summary}.${problems.length ? " " + problems.slice(0, 10).join(" · ") : ""}` };
}

export async function endStudentPlace(_: Result | null, form: FormData): Promise<Result> {
  await requireRole(...WHO);
  const p = z.object({ enrolment: z.uuid(), batch: z.uuid(), status: z.enum(["completed", "dropped"]),
    reason: z.string().trim().min(3, "Give a short reason.").max(300) }).safeParse(Object.fromEntries(form));
  if (!p.success) return { ok: false, message: p.error.issues[0]?.message ?? "Unknown enrolment." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("end_enrolment", { p_enrolment: p.data.enrolment, p_status: p.data.status, p_reason: p.data.reason });
  const r = say(error, "That couldn't be saved.");
  if (!r.ok) return r;
  done(p.data.batch);
  return { ok: true, message: p.data.status === "completed" ? "Marked as completed." : "Removed from the batch." };
}

/** Switch the batch's join link on or off, or replace it with a new code. */
export async function setJoinLink(_: Result | null, form: FormData): Promise<Result> {
  await requireRole(...WHO);
  const p = z.object({ batch: z.uuid(), active: z.enum(["1", "0"]), fresh: z.enum(["1"]).optional() }).safeParse(Object.fromEntries(form));
  if (!p.success) return { ok: false, message: "Unknown batch." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_join_link", { p_batch: p.data.batch, p_active: p.data.active === "1", p_new_code: p.data.fresh === "1" });
  const r = say(error, "That couldn't be saved.");
  if (!r.ok) return r;
  done(p.data.batch);
  return { ok: true, message: p.data.active === "1" ? (p.data.fresh ? "New link made." : "Join link is on.") : "Join link switched off." };
}

/** Approve or decline someone who asked to join through the link. */
export async function decideJoin(_: Result | null, form: FormData): Promise<Result> {
  await requireRole(...WHO);
  const p = z.object({ enrolment: z.uuid(), batch: z.uuid(), approve: z.enum(["1", "0"]) }).safeParse(Object.fromEntries(form));
  if (!p.success) return { ok: false, message: "Unknown request." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("decide_join", { p_enrolment: p.data.enrolment, p_approve: p.data.approve === "1" });
  const r = say(error, "That couldn't be saved.");
  if (!r.ok) return r;
  done(p.data.batch);
  return { ok: true, message: p.data.approve === "1" ? "Approved. They can now see the batch." : "Declined." };
}
