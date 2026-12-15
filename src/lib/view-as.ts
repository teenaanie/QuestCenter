import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getMe, HOME, type Me } from "@/lib/session";
import { visibleBatches, type BatchRow } from "@/lib/data";

/**
 * "View as student": a founder looks at the student pages exactly as one
 * student sees them, read-only. Only founders can start it (checked again on
 * every request, and logged in the audit log). Only the student pages use it;
 * every change still goes through requireRole("student"), which a founder
 * never passes, so nothing can be saved while viewing as someone.
 */
export const VIEW_AS_COOKIE = "qc_view_as";

export type StudentView = Me & { readOnly: boolean; founderName?: string };

export const getStudentView = cache(async (): Promise<StudentView | null> => {
  const me = await getMe();
  if (!me || me === "uninvited") return null;
  if (me.role === "student") return { ...me, readOnly: false };
  if (me.role !== "super_admin") return null;
  const id = (await cookies()).get(VIEW_AS_COOKIE)?.value;
  if (!id || !/^[0-9a-f-]{36}$/.test(id)) return null;
  const supabase = await createClient();
  const { data: p } = await supabase.from("profile").select("id, full_name, email, role, partner_id, active")
    .eq("id", id).eq("role", "student").maybeSingle();
  if (!p) return null;
  return { profileId: p.id, name: p.full_name, email: p.email, role: "student", partnerId: p.partner_id, readOnly: true, founderName: me.name };
});

/** Use at the top of every student page in place of requireRole("student"). */
export async function requireStudentView(): Promise<StudentView> {
  const view = await getStudentView();
  if (view) return view;
  const me = await getMe();
  if (me === null) redirect("/login");
  if (me === "uninvited") redirect("/not-invited");
  redirect(HOME[me.role]);
}

/** The student's own batches (where they are or were enrolled), as the student would see them. */
export async function studentBatches(view: StudentView): Promise<BatchRow[]> {
  const all = await visibleBatches();
  if (!view.readOnly) return all;
  const supabase = await createClient();
  const { data } = await supabase.from("enrolment").select("batch_id")
    .eq("student_id", view.profileId).in("status", ["active", "completed"]);
  const ids = new Set((data ?? []).map((e) => e.batch_id));
  return all.filter((b) => ids.has(b.id));
}
