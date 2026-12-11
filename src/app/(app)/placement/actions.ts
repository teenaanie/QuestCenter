"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { say } from "@/lib/forms";
import { STAGES } from "@/lib/tracking";

type Result = { ok: boolean; message?: string };

function refresh(studentId?: string) {
  revalidatePath("/placement");
  revalidatePath("/student");
  revalidatePath("/student/interview");
  revalidatePath("/partner");
  if (studentId) revalidatePath(`/placement/student/${studentId}`);
}

const Ready = z.object({
  enrolmentId: z.uuid(),
  ready: z.enum(["true", "false"]),
  reason: z.string().trim().max(300).optional(),
  batch: z.uuid().optional(),
});

/**
 * Mark a student ready (or not) for placement. Only the student's teacher or a
 * founder may; the database checks that again and records it in the audit log.
 * Taking the mark off needs a reason, and placement is told.
 */
export async function setPlacementReady(_prev: Result | null, form: FormData): Promise<Result> {
  await requireRole("teacher", "super_admin");
  const p = Ready.safeParse(Object.fromEntries(form));
  if (!p.success) return { ok: false, message: "That request wasn't valid. Reload the page and try again." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_placement_ready", {
    p_enrolment: p.data.enrolmentId, p_ready: p.data.ready === "true", p_reason: p.data.reason || null,
  });
  const r = say(error, "Couldn't save that change. Please try again.");
  if (!r.ok) return r;
  refresh();
  if (p.data.batch) revalidatePath(`/batch/${p.data.batch}/people`);
  return { ok: true, message: p.data.ready === "true" ? "Marked ready for placement." : "Mark taken off." };
}

const stageKeys = Object.keys(STAGES) as [keyof typeof STAGES, ...(keyof typeof STAGES)[]];
const money = z.union([z.literal(""), z.coerce.number().int("Whole rupees only.")
  .min(3000, "Monthly salary looks too low (minimum ₹3,000).").max(500000, "Monthly salary looks too high (maximum ₹5,00,000).")]).optional();
const dateOrEmpty = z.union([z.literal(""), z.iso.date()]).optional();
const Log = z.object({
  student: z.uuid("Choose a student."),
  company: z.string().trim().min(1, "Enter the company.").max(120),
  role_title: z.string().trim().max(120).optional(),
  held_on: z.iso.date("Choose the date."),
  stage: z.enum(stageKeys),
  salary: money,
  joining_on: dateOrEmpty,
  notes: z.string().trim().max(1000).optional(),
});

/**
 * Record a real company interview: a student for themself; a teacher, partner
 * admin, placement or ops for a student. The database checks who may log for
 * whom (a partner admin only for their own students, never a viewer).
 */
export async function logPlacementInterview(_: Result | null, form: FormData): Promise<Result> {
  const me = await requireRole("student", "teacher", "partner", "placement", "ops", "super_admin");
  const p = Log.safeParse({ ...Object.fromEntries(form), student: me.role === "student" ? me.profileId : form.get("student") });
  if (!p.success) return { ok: false, message: p.error.issues[0]?.message };
  const supabase = await createClient();
  const { data, error } = await supabase.from("placement_interview").insert({
    student_id: p.data.student, company: p.data.company, role_title: p.data.role_title || null,
    held_on: p.data.held_on, stage: p.data.stage, notes: p.data.notes || null, entered_by: me.profileId,
    monthly_salary_inr: p.data.salary === "" || p.data.salary == null ? null : p.data.salary,
    joining_on: p.data.joining_on || null,
  }).select("id").single();
  if (error) {
    console.error("logPlacementInterview failed", { code: error.code });
    return { ok: false, message: error.code === "42501" ? "You can't add interviews for this student." : "Couldn't save the interview. Please try again." };
  }
  // Placement staff entering it themselves is a confirmation; a student's own entry waits for them.
  if (me.role === "placement" || me.role === "ops" || me.role === "super_admin") {
    await supabase.rpc("confirm_placement", { p_id: data.id, p_confirmed: true });
  }
  refresh(p.data.student);
  return { ok: true, message: `${p.data.company} added.` };
}

const StageForm = z.object({ id: z.uuid(), stage: z.enum(stageKeys), salary: money, joining_on: dateOrEmpty });

export async function updatePlacementStage(_: Result | null, form: FormData): Promise<Result> {
  await requireRole("student", "teacher", "partner", "placement", "ops", "super_admin");
  const p = StageForm.safeParse(Object.fromEntries(form));
  if (!p.success) return { ok: false, message: p.error.issues[0]?.message ?? "That change wasn't valid." };
  const supabase = await createClient();
  const patch: Record<string, unknown> = { stage: p.data.stage, updated_at: new Date().toISOString() };
  if (p.data.salary !== undefined) patch.monthly_salary_inr = p.data.salary === "" ? null : p.data.salary;
  if (p.data.joining_on !== undefined) patch.joining_on = p.data.joining_on || null;
  if (p.data.stage === "left_job" || p.data.stage === "offer_withdrawn") patch.ended_on = new Date().toISOString().slice(0, 10);
  const { data, error } = await supabase.from("placement_interview").update(patch).eq("id", p.data.id).select("id, student_id");
  if (error || !data?.length) return { ok: false, message: "Couldn't update it." };
  refresh(data[0].student_id);
  return { ok: true, message: "Updated." };
}

/** Placement confirms an offer or placement that a student reported themselves. */
export async function confirmPlacement(_: Result | null, form: FormData): Promise<Result> {
  await requireRole("placement", "ops", "super_admin");
  const p = z.object({ id: z.uuid(), on: z.enum(["1", "0"]), student: z.uuid().optional() }).safeParse(Object.fromEntries(form));
  if (!p.success) return { ok: false, message: "That request wasn't valid." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("confirm_placement", { p_id: p.data.id, p_confirmed: p.data.on === "1" });
  const r = say(error, "Couldn't save that.");
  if (!r.ok) return r;
  refresh(p.data.student);
  return { ok: true, message: p.data.on === "1" ? "Confirmed." : "Marked unconfirmed." };
}
