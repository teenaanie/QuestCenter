"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { checkCaps, AiUnavailable } from "@/lib/ai";
import { getBatch, draftBatchPlan, draftStudentPlan, loadPlan, breaksFor, moduleBatchPlan } from "@/lib/plans";
import { previewShift, type Break } from "@/lib/schedule";

export type Result = { ok: true; message?: string } | { ok: false; message: string };
const STAFF = ["teacher", "ops", "super_admin"] as const;

function fail(e: unknown, fallback: string): Result {
  if (e instanceof AiUnavailable) return { ok: false, message: e.message };
  if (e instanceof Error && !/\(\w+\)$/.test(e.message)) return { ok: false, message: e.message };
  console.error(fallback, e instanceof Error ? e.message : e);
  return { ok: false, message: fallback };
}

const Id = z.uuid();

export async function generateBatchPlan(_: Result | null, form: FormData): Promise<Result> {
  const me = await requireRole(...STAFF);
  const batchId = Id.safeParse(form.get("batchId"));
  if (!batchId.success) return { ok: false, message: "Reload the page and try again." };
  try {
    const batch = await getBatch(batchId.data);
    if (!batch) return { ok: false, message: "You don't have access to this batch." };
    await checkCaps("plan");
    await draftBatchPlan(batch, me.profileId);
  } catch (e) {
    return fail(e, "Couldn't draft the plan. Please try again.");
  }
  revalidatePath(`/batch/${batchId.data}/plan`);
  return { ok: true, message: "Draft ready. Review it below, edit anything, then approve it." };
}

export async function startPlanFromModules(_: Result | null, form: FormData): Promise<Result> {
  const me = await requireRole(...STAFF);
  const batchId = Id.safeParse(form.get("batchId"));
  if (!batchId.success) return { ok: false, message: "Reload the page and try again." };
  try {
    const batch = await getBatch(batchId.data);
    if (!batch) return { ok: false, message: "You don't have access to this batch." };
    await moduleBatchPlan(batch, me.profileId);
  } catch (e) {
    return fail(e, "Couldn't start the plan. Please try again.");
  }
  revalidatePath(`/batch/${batchId.data}/plan`);
  return { ok: true, message: "Draft ready from the course modules. Edit any unit, then approve it." };
}

export async function generateStudentPlan(_: Result | null, form: FormData): Promise<Result> {
  const me = await requireRole(...STAFF);
  const ids = z.object({ batchId: Id, studentId: Id }).safeParse({ batchId: form.get("batchId"), studentId: form.get("studentId") });
  if (!ids.success) return { ok: false, message: "Reload the page and try again." };
  try {
    const batch = await getBatch(ids.data.batchId);
    if (!batch) return { ok: false, message: "You don't have access to this batch." };
    await checkCaps("plan_adjust");
    await draftStudentPlan(batch, ids.data.studentId, me.profileId);
  } catch (e) {
    return fail(e, "Couldn't draft the adjustment. Please try again.");
  }
  revalidatePath(`/batch/${ids.data.batchId}/plan/student/${ids.data.studentId}`);
  return { ok: true, message: "Suggested adjustment ready. Review it, then approve." };
}

export async function approvePlan(_: Result | null, form: FormData): Promise<Result> {
  await requireRole(...STAFF);
  const planId = Id.safeParse(form.get("planId"));
  if (!planId.success) return { ok: false, message: "Reload the page and try again." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("approve_plan", { p_plan: planId.data });
  if (error) {
    console.error("approve_plan failed", { code: error.code });
    return { ok: false, message: error.code === "42501" ? "Only this batch's teacher or ops can approve." : "Couldn't approve. Please try again." };
  }
  revalidatePath("/", "layout");
  return { ok: true, message: "Approved. Students now see this plan." };
}

export async function discardDraft(_: Result | null, form: FormData): Promise<Result> {
  await requireRole(...STAFF);
  const planId = Id.safeParse(form.get("planId"));
  if (!planId.success) return { ok: false, message: "Reload the page and try again." };
  const supabase = await createClient();
  const { error, count } = await supabase
    .from("learning_plan").update({ status: "archived" }, { count: "exact" }).eq("id", planId.data).eq("status", "draft");
  if (error || !count) return { ok: false, message: "Couldn't discard the draft." };
  revalidatePath("/", "layout");
  return { ok: true, message: "Draft discarded." };
}

const lines = (v: FormDataEntryValue | null) =>
  String(v ?? "").split("\n").map((s) => s.trim()).filter(Boolean).slice(0, 8);

const UnitEdit = z.object({
  unitId: Id,
  title: z.string().trim().min(1, "Give the unit a title.").max(160),
  tips: z.string().trim().max(1000),
});

export async function updateUnit(_: Result | null, form: FormData): Promise<Result> {
  await requireRole(...STAFF);
  const parsed = UnitEdit.safeParse({ unitId: form.get("unitId"), title: form.get("title"), tips: form.get("tips") ?? "" });
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Check the fields." };
  const supabase = await createClient();
  const { error, count } = await supabase.from("plan_unit").update({
    title: parsed.data.title, tips: parsed.data.tips || null,
    topics: lines(form.get("topics")), outcomes: lines(form.get("outcomes")),
  }, { count: "exact" }).eq("id", parsed.data.unitId);
  if (error || !count) return { ok: false, message: "Couldn't save. You may not be able to edit this plan." };
  revalidatePath("/", "layout");
  return { ok: true, message: "Saved." };
}

const BreakInput = z.object({
  batchId: Id,
  scope: z.enum(["batch", "organisation", "tqc", "student"]),
  studentId: Id.optional(),
  kind: z.enum(["holiday", "exam", "other"]),
  label: z.string().trim().min(1, "Give the break a name, e.g. Diwali.").max(80),
  starts_on: z.iso.date("Pick a start date."),
  ends_on: z.iso.date("Pick an end date."),
  confirm: z.enum(["0", "1"]),
}).refine((b) => b.ends_on >= b.starts_on, { message: "The break must end on or after its start date." })
  .refine((b) => b.scope !== "student" || b.studentId, { message: "Pick a student." });

export type BreakValues = { label: string; kind: string; starts_on: string; ends_on: string; scope: string; studentId: string };
export type BreakPreview = Result & {
  preview?: { moved: number; endBefore: string; endAfter: string; first?: string };
  // Echoed back so the form keeps what was typed between preview and confirm.
  values?: BreakValues;
};

/** First submit shows what moves; the second (confirm=1) saves it (PRD FR-PLAN-5). */
export async function addBreak(_: BreakPreview | null, form: FormData): Promise<BreakPreview> {
  const me = await requireRole(...STAFF);
  const parsed = BreakInput.safeParse({
    batchId: form.get("batchId"), scope: form.get("scope"), studentId: form.get("studentId") || undefined,
    kind: form.get("kind"), label: form.get("label"), starts_on: form.get("starts_on"), ends_on: form.get("ends_on"),
    confirm: form.get("confirm") ?? "0",
  });
  const values: BreakValues = {
    label: String(form.get("label") ?? ""), kind: String(form.get("kind") ?? "holiday"),
    starts_on: String(form.get("starts_on") ?? ""), ends_on: String(form.get("ends_on") ?? ""),
    scope: String(form.get("scope") ?? "batch"), studentId: String(form.get("studentId") ?? ""),
  };
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Check the fields.", values };
  const b = parsed.data;
  if ((b.scope === "organisation" || b.scope === "tqc") && !["ops", "super_admin"].includes(me.role)) {
    return { ok: false, message: "Only TQC's team can add a break for a whole organisation or every batch.", values };
  }
  const batch = await getBatch(b.batchId);
  if (!batch) return { ok: false, message: "You don't have access to this batch." };

  if (b.confirm === "0") {
    const plan = (await loadPlan(batch, { which: "approved" })) ?? (await loadPlan(batch, { which: "draft" }));
    if (!plan) return { ok: true, values, message: "No plan yet, so nothing moves. Confirm to save the break.", preview: { moved: 0, endBefore: batch.endsOn, endAfter: batch.endsOn } };
    const existing: Break[] = await breaksFor(batch, b.scope === "student" ? b.studentId : undefined);
    const p = previewShift(plan.startsOn, plan.cadence, plan.units.length, existing, b);
    return {
      ok: true,
      values,
      preview: { moved: p.moved.length, endBefore: p.endBefore, endAfter: p.endAfter, first: p.moved[0] ? plan.units[p.moved[0].index].title : undefined },
    };
  }

  const supabase = await createClient();
  const { error } = await supabase.from("plan_break").insert({
    is_tqc: b.scope === "tqc",
    partner_id: b.scope === "organisation" ? batch.partnerId : null,
    batch_id: b.scope === "batch" ? batch.id : null,
    student_id: b.scope === "student" ? b.studentId : null,
    kind: b.kind, label: b.label, starts_on: b.starts_on, ends_on: b.ends_on, created_by: me.profileId,
  });
  if (error) {
    console.error("add break failed", { code: error.code });
    return { ok: false, message: "Couldn't save the break." };
  }
  revalidatePath("/", "layout");
  return { ok: true, message: b.scope === "tqc" ? `${b.label} added for every TQC batch. Later units have moved.` : `${b.label} added. Later units have moved.` };
}

export async function deleteBreak(_: Result | null, form: FormData): Promise<Result> {
  await requireRole(...STAFF);
  const id = Id.safeParse(form.get("breakId"));
  if (!id.success) return { ok: false, message: "Reload the page and try again." };
  const supabase = await createClient();
  const { error, count } = await supabase.from("plan_break").delete({ count: "exact" }).eq("id", id.data);
  if (error || !count) return { ok: false, message: "Couldn't remove that break." };
  revalidatePath("/", "layout");
  return { ok: true, message: "Break removed." };
}

/** A student marks a unit started or done. */
export async function setProgress(_: Result | null, form: FormData): Promise<Result> {
  const me = await requireRole("student");
  const parsed = z.object({ unitId: Id, status: z.enum(["in_progress", "done", "clear"]) })
    .safeParse({ unitId: form.get("unitId"), status: form.get("status") });
  if (!parsed.success) return { ok: false, message: "Reload the page and try again." };
  const supabase = await createClient();
  const { error } = parsed.data.status === "clear"
    ? await supabase.from("plan_progress").delete().eq("student_id", me.profileId).eq("unit_id", parsed.data.unitId)
    : await supabase.from("plan_progress").upsert({
        student_id: me.profileId, unit_id: parsed.data.unitId, status: parsed.data.status, updated_at: new Date().toISOString(),
      });
  if (error) return { ok: false, message: "Couldn't save. Please try again." };
  revalidatePath("/student");
  return { ok: true };
}
