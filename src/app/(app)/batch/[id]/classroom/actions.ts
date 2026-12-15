"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { classroomEnv } from "@/lib/env";
import { coursesForBatch, syncBatch } from "@/lib/classroom/sync";
import type { Result } from "@/lib/forms";

const Batch = z.string().uuid();

async function allowed(batch: string) {
  const me = await requireRole("teacher", "ops", "super_admin", "partner");
  if (!classroomEnv().ready) return { me, ok: false as const, message: "The Classroom connection isn't set up yet." };
  const supabase = await createClient();
  const { data } = await supabase.rpc("can_manage_classroom", { p_batch: batch });
  return data ? { me, ok: true as const } : { me, ok: false as const, message: "You can't manage this batch's Classroom." };
}

/** Choose the Classroom class for the batch (from the connected account's own classes), then sync. */
export async function chooseCourse(_: Result | null, form: FormData): Promise<Result> {
  const batch = Batch.safeParse(form.get("batch"));
  const course = z.string().regex(/^[0-9]{6,20}$/).safeParse(form.get("course"));
  if (!batch.success || !course.success) return { ok: false, message: "Choose a class." };
  const a = await allowed(batch.data);
  if (!a.ok) return a;
  let classes;
  try { classes = await coursesForBatch(batch.data); } catch { return { ok: false, message: "Couldn't read your Classroom classes from Google. Connect again." }; }
  const pick = classes.find((c) => c.id === course.data);
  if (!pick) return { ok: false, message: "That class isn't one the connected Google account teaches." };
  const db = createAdminClient();
  await db.from("classroom_sync").update({ course_id: pick.id, course_name: pick.name.slice(0, 200), updated_at: new Date().toISOString() }).eq("batch_id", batch.data);
  await db.from("audit_event").insert({ actor_id: a.me.profileId, action: "classroom_choose_course", entity: "batch", entity_id: batch.data, after: { course_id: pick.id } });
  const r = await syncBatch(batch.data);
  revalidatePath(`/batch/${batch.data}/classroom`);
  revalidatePath(`/batch/${batch.data}/assignments`);
  return { ok: r.ok, message: r.ok ? `Linked to "${pick.name}". ${r.message}` : r.message };
}

export async function syncNow(_: Result | null, form: FormData): Promise<Result> {
  const batch = Batch.safeParse(form.get("batch"));
  if (!batch.success) return { ok: false, message: "Unknown batch." };
  const a = await allowed(batch.data);
  if (!a.ok) return a;
  const r = await syncBatch(batch.data);
  revalidatePath(`/batch/${batch.data}/classroom`);
  revalidatePath(`/batch/${batch.data}/assignments`);
  return r;
}

/** Stops syncing this batch. Copied assignments and marks stay; the Google access is removed if no other batch uses it. */
export async function disconnect(_: Result | null, form: FormData): Promise<Result> {
  const batch = Batch.safeParse(form.get("batch"));
  if (!batch.success) return { ok: false, message: "Unknown batch." };
  const a = await allowed(batch.data);
  if (!a.ok) return a;
  const db = createAdminClient();
  const { data: link } = await db.from("classroom_sync").select("connected_by").eq("batch_id", batch.data).maybeSingle();
  await db.from("classroom_sync").delete().eq("batch_id", batch.data);
  await db.from("classroom_unmatched").delete().eq("batch_id", batch.data);
  if (link) {
    const { count } = await db.from("classroom_sync").select("batch_id", { count: "exact", head: true }).eq("connected_by", link.connected_by);
    if (!count) await db.rpc("classroom_drop_grant", { p_profile: link.connected_by });
  }
  await db.from("audit_event").insert({ actor_id: a.me.profileId, action: "classroom_disconnect", entity: "batch", entity_id: batch.data });
  revalidatePath(`/batch/${batch.data}/classroom`);
  return { ok: true, message: "Disconnected. Assignments already copied stay in QuestConnect." };
}

/**
 * Adds chosen students from the "Needs linking" list to the batch (name and
 * email from Classroom), then syncs so their hand-ins and marks come through.
 * Only emails on this batch's list are accepted, and the database's own
 * add_student_to_batch rules apply (as the signed-in person).
 */
export async function addFromClassroom(_: Result | null, form: FormData): Promise<Result> {
  const batch = Batch.safeParse(form.get("batch"));
  if (!batch.success) return { ok: false, message: "Unknown batch." };
  const picked = [...new Set(form.getAll("email").map((e) => String(e).trim().toLowerCase()))];
  if (!picked.length) return { ok: false, message: "Tick at least one student." };
  if (picked.length > 300) return { ok: false, message: "Add at most 300 at a time." };
  const a = await allowed(batch.data);
  if (!a.ok) return a;
  const supabase = await createClient();
  const { data: list } = await supabase.from("classroom_unmatched").select("email, name").eq("batch_id", batch.data).in("email", picked);
  const rows = (list ?? []).filter((r) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(r.email));
  if (!rows.length) return { ok: false, message: "None of the ticked students can be added (no email shared by Classroom)." };

  let added = 0, already = 0;
  const problems: string[] = [];
  for (const r of rows) {
    const name = (r.name ?? "").trim().length >= 2 ? r.name!.trim().slice(0, 120) : r.email.split("@")[0];
    const { data, error } = await supabase.rpc("add_student_to_batch", { p_batch: batch.data, p_email: r.email, p_name: name, p_background: {} });
    if (error) problems.push(`${r.email}: ${error.message.slice(0, 120)}`);
    else if (data === "already" || data === "already_pending") already++;
    else added++;
  }
  const s = await syncBatch(batch.data);
  revalidatePath(`/batch/${batch.data}/classroom`);
  revalidatePath(`/batch/${batch.data}/people`);
  revalidatePath(`/batch/${batch.data}/assignments`);
  const summary = [`${added} added`, already ? `${already} already in the batch` : "", problems.length ? `${problems.length} not added` : ""].filter(Boolean).join(", ");
  return {
    ok: problems.length === 0 && s.ok,
    message: `${summary}. ${s.message}${problems.length ? " Not added: " + problems.slice(0, 8).join(" · ") : ""}`,
  };
}

/**
 * Add one of the Classroom class's teachers to this batch: an existing
 * QuestConnect teacher is assigned; someone new is first created as a teacher
 * of the batch's partner; a TQC teacher is linked to the partner first
 * (founders and ops only). Everything goes through the usual database checks.
 */
export async function addClassroomTeacher(_: Result | null, form: FormData): Promise<Result> {
  const batch = Batch.safeParse(form.get("batch"));
  const email = z.string().email().max(254).safeParse(String(form.get("email") ?? "").trim().toLowerCase());
  if (!batch.success || !email.success) return { ok: false, message: "Unknown teacher." };
  const a = await allowed(batch.data);
  if (!a.ok) return a;
  const supabase = await createClient();
  const { data: rows, error: e1 } = await supabase.rpc("classroom_teacher_status", { p_batch: batch.data });
  const row = (rows as { email: string; name: string | null; profile_id: string | null; status: string }[] | null)?.find((r) => r.email === email.data);
  if (e1 || !row) return { ok: false, message: "That teacher isn't in this class's Classroom list. Sync again." };
  const { data: b } = await supabase.from("batch").select("partner_id").eq("id", batch.data).maybeSingle();
  if (!b) return { ok: false, message: "Unknown batch." };

  let teacher = row.profile_id;
  if (row.status === "on_batch") return { ok: true, message: "Already teaching this batch." };
  if (row.status === "other_role") return { ok: false, message: "This person uses QuestConnect in another role (for example a founder), so they can't be a batch teacher." };
  if (row.status === "inactive") return { ok: false, message: "This teacher is switched off. Switch them on under Teachers first." };
  if (row.status === "other_partner") return { ok: false, message: "This teacher belongs to another partner." };
  if (row.status === "new") {
    const name = (row.name ?? "").trim().length >= 2 ? row.name!.trim().slice(0, 120) : row.email.split("@")[0];
    const { data: id, error } = await supabase.rpc("save_staff", {
      p_profile: null, p_role: "teacher", p_email: row.email, p_name: name, p_home: b.partner_id, p_level: null, p_active: true,
      p_phone: null, p_qualification: null, p_notes: "Added from Google Classroom.", p_address_line: null, p_city: null, p_state: null, p_pin: null,
    } as never);
    if (error) return { ok: false, message: error.code === "42501" ? "Only a partner admin, ops or a founder can add new teachers." : error.message.slice(0, 200) };
    teacher = id as string;
  }
  if (row.status === "tqc_unlinked") {
    const { error } = await supabase.rpc("set_partner_teacher", { p_partner: b.partner_id, p_teacher: teacher, p_on: true });
    if (error) return { ok: false, message: error.code === "42501" ? "This is a TQC teacher. Ask ops or a founder to link them to this partner." : error.message.slice(0, 200) };
  }
  const { error } = await supabase.rpc("set_batch_teacher", { p_batch: batch.data, p_teacher: teacher, p_on: true, p_lead: false });
  if (error) return { ok: false, message: error.code === "42501" ? "You can't assign teachers to this batch." : error.message.slice(0, 200) };
  revalidatePath(`/batch/${batch.data}/classroom`);
  revalidatePath(`/batch/${batch.data}/people`);
  revalidatePath(`/batch/${batch.data}`);
  revalidatePath("/teachers");
  return { ok: true, message: row.status === "new" ? `${row.name ?? row.email} added as a teacher and assigned to this batch. They sign in with ${row.email}.` : `${row.name ?? row.email} now teaches this batch.` };
}
