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
  return { ok: true, message: "Disconnected. Assignments already copied stay in Mera Safar." };
}
