"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

const Input = z.object({
  enrolmentId: z.uuid(),
  ready: z.enum(["true", "false"]),
});

export type ToggleResult = { ok: true } | { ok: false; message: string };

/** Mark a student ready (or not) for placement. The database checks the role again and records it in the audit log. */
export async function setPlacementReady(_prev: ToggleResult | null, form: FormData): Promise<ToggleResult> {
  await requireRole("placement", "ops", "super_admin");
  const parsed = Input.safeParse({ enrolmentId: form.get("enrolmentId"), ready: form.get("ready") });
  if (!parsed.success) return { ok: false, message: "That request wasn't valid. Reload the page and try again." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("set_placement_ready", {
    p_enrolment: parsed.data.enrolmentId,
    p_ready: parsed.data.ready === "true",
  });
  if (error) {
    console.error("setPlacementReady failed", { code: error.code });
    return { ok: false, message: "Couldn't save that change. Please try again." };
  }
  revalidatePath("/placement");
  return { ok: true };
}

type Result = { ok: boolean; message?: string };

const Log = z.object({
  student: z.uuid("Choose a student."),
  company: z.string().trim().min(1, "Enter the company.").max(120),
  role_title: z.string().trim().max(120).optional(),
  held_on: z.iso.date("Choose the date."),
  stage: z.enum(["applied", "interviewed", "next_round", "offer", "joined", "not_selected"]),
  notes: z.string().trim().max(1000).optional(),
});

/** Record a real company interview (student for themself; teacher, placement or ops for a student). */
export async function logPlacementInterview(_: Result | null, form: FormData): Promise<Result> {
  const me = await requireRole("student", "teacher", "placement", "ops", "super_admin");
  const p = Log.safeParse({ ...Object.fromEntries(form), student: me.role === "student" ? me.profileId : form.get("student") });
  if (!p.success) return { ok: false, message: p.error.issues[0]?.message };
  const supabase = await createClient();
  const { error } = await supabase.from("placement_interview").insert({
    student_id: p.data.student, company: p.data.company, role_title: p.data.role_title || null,
    held_on: p.data.held_on, stage: p.data.stage, notes: p.data.notes || null, entered_by: me.profileId,
  });
  if (error) {
    console.error("logPlacementInterview failed", { code: error.code });
    return { ok: false, message: error.code === "42501" ? "You can't add interviews for this student." : "Couldn't save the interview. Please try again." };
  }
  revalidatePath("/placement");
  revalidatePath("/student/interview");
  return { ok: true, message: `${p.data.company} added.` };
}

const Stage = z.object({ id: z.uuid(), stage: Log.shape.stage });

export async function updatePlacementStage(_: Result | null, form: FormData): Promise<Result> {
  await requireRole("student", "teacher", "placement", "ops", "super_admin");
  const p = Stage.safeParse(Object.fromEntries(form));
  if (!p.success) return { ok: false, message: "That change wasn't valid." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("placement_interview")
    .update({ stage: p.data.stage, updated_at: new Date().toISOString() }).eq("id", p.data.id).select("id");
  if (error || !data?.length) return { ok: false, message: "Couldn't update it." };
  revalidatePath("/placement");
  revalidatePath("/student/interview");
  return { ok: true, message: "Updated." };
}
