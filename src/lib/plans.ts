import "server-only";
import { z } from "zod/v4";
import { createClient } from "@/lib/supabase/server";
import { programmesFor, combine } from "@/lib/batch-programmes";
import { structured } from "@/lib/ai";
import { spreadModules } from "@/lib/plan-spread";
import { getSetting, type Module, type Background } from "@/lib/data";
import { schedule, unitsThatFit, pace, unitState, todayIST, daysBetween, type Break, type Cadence, type Slot, type UnitState, type Pace } from "@/lib/schedule";

/** Prompt versions are logged with every call, so quality changes can be traced (checklist A5). */
export const PLAN_PROMPT = "plan_v1";
export const ADJUST_PROMPT = "plan_adjust_v2";

const Unit = z.object({
  title: z.string().describe("Short name for this week or month, e.g. 'Mean, median and mode'"),
  module_title: z.string().describe("Exactly one of the programme's module titles"),
  topics: z.array(z.string()).describe("2 to 5 topics covered"),
  outcomes: z.array(z.string()).describe("2 or 3 things the student can do by the end, starting with a verb"),
  tips: z.string().describe("One or two practical sentences for students at this level"),
});

const PlanOut = z.object({
  summary: z.string().describe("Two sentences for the teacher on how the plan is paced and why"),
  units: z.array(Unit),
});

const AdjustOut = z.object({
  summary: z.string().describe("Two sentences for the teacher on what changed for this student and why"),
  units: z.array(Unit.extend({
    change_note: z.string().describe("Empty if the unit is unchanged; otherwise a few words on what changed"),
  })),
});

const PLAN_SYSTEM = `You plan courses for The Quest Center (TQC), an Indian non-profit that teaches job skills to students in smaller colleges and partner non-profits, most of them first-generation graduates with beginner English.

You write the learning plan for one batch. Rules:
- Produce exactly the number of units asked for. Each unit is one week or one month, as stated.
- Follow the programme's modules in the order given. Every module must appear. Give each module a share of units in proportion to its hours.
- Use only topics from the programme. Do not invent new subjects.
- Leave the last unit or two for revision, the final project or assignments if the programme has them.
- Write in simple, clear English a beginner can read. No jargon without a short explanation.
- Pace for the batch described: slower and with more practice when English or assessment scores are low.`;

const ADJUST_SYSTEM = `You adjust a batch's approved learning plan for one student of The Quest Center (TQC), an Indian non-profit.

You get the batch plan and the student's level (degree, year, assessment score out of 100, English level). Rules:
- Keep exactly the same number of units, so the student still finishes with the batch.
- Change only what helps this student: for a low score or low English, turn a later revision unit into extra practice on the hardest early topics, and add simpler tips; for a high score, add stretch goals in tips and move faster through basics.
- The student may be away for some days (you get the dates and the number of days). Their units then run later than the batch's, so lighten the units around and after the leave: keep the essential topics, move stretch or repeat material out, and add a short catch-up tip. Never mention why they are away.
- Keep module order. Do not invent subjects outside the plan.
- For each unit you change, say what changed in change_note in a few words. Leave change_note empty for units you keep.
- Simple, clear English.`;

type Mix = { students: number; english: Record<string, number>; degrees: Record<string, number>; avgScore: number | null };

function describeMix(rows: { background: Background }[]): Mix {
  const english: Record<string, number> = {};
  const degrees: Record<string, number> = {};
  let total = 0, scored = 0;
  for (const r of rows) {
    const b = r.background ?? {};
    if (b.english_level) english[b.english_level] = (english[b.english_level] ?? 0) + 1;
    if (b.degree) degrees[b.degree] = (degrees[b.degree] ?? 0) + 1;
    if (typeof b.assessment_score === "number") { total += b.assessment_score; scored++; }
  }
  return { students: rows.length, english, degrees, avgScore: scored ? Math.round(total / scored) : null };
}

export type BatchInfo = {
  id: string; name: string; startsOn: string; endsOn: string; cadence: Cadence; partnerId: string; programmeId: string;
  /** Every programme the batch runs, main first (0041). Modules follow this order. */
  programmeIds: string[];
  programmeTitle: string; programmeCode: string; modules: Module[];
};

export async function getBatch(batchId: string): Promise<BatchInfo | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("batch")
    .select("id, name, starts_on, ends_on, plan_cadence, partner_id, programme_id, programme:programme_id(code, title, modules)")
    .eq("id", batchId)
    .maybeSingle();
  if (!data) return null;
  const p = Array.isArray(data.programme) ? data.programme[0] : data.programme;
  const list = (await programmesFor([data.id])).get(data.id) ?? [];
  const all = list.length ? combine(list) : { ids: [data.programme_id], title: p?.title ?? "", code: p?.code ?? "", modules: (p?.modules ?? []) as Module[] };
  return {
    id: data.id, name: data.name, startsOn: data.starts_on, endsOn: data.ends_on, programmeId: data.programme_id,
    programmeIds: all.ids, cadence: data.plan_cadence as Cadence, partnerId: data.partner_id,
    programmeTitle: all.title, programmeCode: all.code, modules: all.modules,
  };
}

export type BreakRow = Break & { id: string; scope: "organisation" | "batch" | "student"; student_id: string | null };

/** Breaks that apply to a batch (and optionally to one student in it). */
export async function breaksFor(batch: BatchInfo, studentId?: string): Promise<BreakRow[]> {
  const supabase = await createClient();
  const filters = ["is_tqc.eq.true", `partner_id.eq.${batch.partnerId}`, `batch_id.eq.${batch.id}`];
  if (studentId) filters.push(`student_id.eq.${studentId}`);
  const { data, error } = await supabase
    .from("plan_break")
    .select("id, partner_id, batch_id, student_id, is_tqc, kind, label, starts_on, ends_on")
    .or(filters.join(","))
    .order("starts_on")
    .limit(100);
  if (error) throw new Error(`Couldn't load breaks (${error.code})`);
  return (data ?? []).map((b) => ({
    id: b.id, kind: b.kind, label: b.label, starts_on: b.starts_on, ends_on: b.ends_on, student_id: b.student_id,
    scope: b.is_tqc || b.partner_id ? "organisation" : b.batch_id ? "batch" : "student",
  }));
}

export type PlanUnitView = {
  id: string; seq: number; title: string; moduleTitle: string | null; topics: string[]; outcomes: string[];
  tips: string | null; changeNote: string | null; slot: Slot; state: UnitState;
};

export type PlanView = {
  id: string; status: "draft" | "approved" | "archived"; cadence: Cadence; startsOn: string; endsOn: string;
  studentId: string | null; source: string; summary: string | null; approvedAt: string | null;
  units: PlanUnitView[]; pace: Pace; doneCount: number;
};

/**
 * A batch plan (studentId omitted) or a student's adjusted plan.
 * which = "approved": what students follow. which = "draft": the one under review.
 */
export async function loadPlan(
  batch: BatchInfo,
  opts: { studentId?: string; progressFor?: string; which?: "approved" | "draft" } = {},
): Promise<PlanView | null> {
  const supabase = await createClient();
  let q = supabase
    .from("learning_plan")
    .select("id, status, cadence, starts_on, student_id, source, summary, approved_at, plan_unit(id, seq, title, module_title, topics, outcomes, tips, change_note)")
    .eq("batch_id", batch.id)
    .eq("status", opts.which ?? "approved");
  q = opts.studentId ? q.eq("student_id", opts.studentId) : q.is("student_id", null);
  const { data: plan, error } = await q.maybeSingle();
  if (error) throw new Error(`Couldn't load the plan (${error.code})`);
  if (!plan) return null;

  const units = [...(plan.plan_unit ?? [])].sort((a, b) => a.seq - b.seq);
  const breaks = await breaksFor(batch, opts.studentId ?? opts.progressFor);
  const slots = schedule(plan.starts_on, plan.cadence as Cadence, units.length, breaks);

  let progress = new Map<string, "done" | "in_progress">();
  if (opts.progressFor) {
    const { data: rows } = await supabase
      .from("plan_progress").select("unit_id, status").eq("student_id", opts.progressFor)
      .in("unit_id", units.map((u) => u.id));
    progress = new Map((rows ?? []).map((r) => [r.unit_id, r.status as "done" | "in_progress"]));
  }

  const today = todayIST();
  const threshold = await getSetting<number>("plan.behind_threshold_weeks", 2);
  const view = units.map((u, i) => ({
    id: u.id, seq: u.seq, title: u.title, moduleTitle: u.module_title,
    topics: (u.topics ?? []) as string[], outcomes: (u.outcomes ?? []) as string[],
    tips: u.tips, changeNote: u.change_note || null, slot: slots[i],
    state: unitState(slots[i], today, progress.get(u.id)),
  }));
  const doneCount = view.filter((u) => u.state === "done").length;
  return {
    id: plan.id, status: plan.status as PlanView["status"], cadence: plan.cadence as Cadence,
    startsOn: plan.starts_on, endsOn: slots.at(-1)?.endsOn ?? plan.starts_on,
    studentId: plan.student_id, source: plan.source, summary: plan.summary, approvedAt: plan.approved_at,
    units: view, doneCount, pace: pace(slots, doneCount, today, plan.cadence as Cadence, threshold),
  };
}

/** The plan a student follows: their own approved adjustment, else the batch plan. */
export async function planForStudent(batch: BatchInfo, studentId: string) {
  return (
    (await loadPlan(batch, { which: "approved", studentId, progressFor: studentId })) ??
    (await loadPlan(batch, { which: "approved", progressFor: studentId }))
  );
}

/** Asks Claude for a batch plan and saves it as a draft for the teacher to review. */
export async function draftBatchPlan(batch: BatchInfo, profileId: string) {
  const supabase = await createClient();
  const { data: rows, error } = await supabase
    .from("enrolment").select("background").eq("batch_id", batch.id).eq("status", "active").limit(500);
  if (error) throw new Error(`Couldn't read the batch (${error.code})`);
  const mix = describeMix((rows ?? []) as { background: Background }[]);
  const breaks = await breaksFor(batch);
  const count = unitsThatFit(batch.startsOn, batch.endsOn, batch.cadence, breaks);

  // No names, emails or individual records go to the AI: only the batch's mix (PRD §11.2).
  const user = [
    `Programme: ${batch.programmeCode} ${batch.programmeTitle}`,
    `Modules in order (title, hours, topics):`,
    ...batch.modules.map((m, i) => `${i + 1}. ${m.title} (${m.hours} h): ${m.topics.join("; ")}`),
    ``,
    `Units needed: exactly ${count} ${batch.cadence === "weekly" ? "weekly" : "monthly"} units.`,
    `Batch: ${mix.students} students. English levels: ${JSON.stringify(mix.english)}. Degrees: ${JSON.stringify(mix.degrees)}. Average assessment score: ${mix.avgScore ?? "unknown"} out of 100.`,
  ].join("\n");

  const out = await structured({
    job: "plan", profileId, promptVersion: PLAN_PROMPT, system: PLAN_SYSTEM, user, schema: PlanOut,
    maxTokens: 16000, effort: "low", sessionRef: `batch:${batch.id}`,
  });
  const units = fitCount(out.units, count);
  return savePlan({
    batchId: batch.id, studentId: null, cadence: batch.cadence, startsOn: batch.startsOn,
    source: "ai", summary: out.summary, profileId, units,
  });
}

/** A draft plan with no AI: the programme's modules spread over the batch's weeks or months by hours. */
export async function moduleBatchPlan(batch: BatchInfo, profileId: string) {
  const breaks = await breaksFor(batch);
  const count = unitsThatFit(batch.startsOn, batch.endsOn, batch.cadence, breaks);
  if (count < 1) throw new Error("The batch dates leave no room for a plan. Check the start and end dates.");
  const units = spreadModules(batch.modules, count);
  return savePlan({
    batchId: batch.id, studentId: null, cadence: batch.cadence, startsOn: batch.startsOn, source: "template",
    summary: `Built from the ${batch.programmeCode} modules, spread over ${count} ${batch.cadence === "weekly" ? "weeks" : "months"} by their hours. Edit any unit before approving.`,
    profileId, units: units.map((u) => ({ ...u, tips: "" })),
  });
}

/** Asks Claude to adjust the approved batch plan for one student; saved as a draft. */
export async function draftStudentPlan(batch: BatchInfo, studentId: string, profileId: string) {
  const base = await loadPlan(batch);
  if (!base || base.status !== "approved") throw new Error("Approve the batch plan before adjusting it for a student.");
  const supabase = await createClient();
  const { data: enr } = await supabase
    .from("enrolment").select("background").eq("batch_id", batch.id).eq("student_id", studentId).eq("status", "active").maybeSingle();
  if (!enr) throw new Error("That student isn't in this batch.");
  const b = (enr.background ?? {}) as Background;
  // Only the dates go to the AI, not the reason or the name (a sick-leave label can be private).
  const away = (await breaksFor(batch, studentId)).filter((x) => x.scope === "student");
  const awayDays = away.reduce((n, x) => n + daysBetween(x.starts_on, x.ends_on) + 1, 0);

  const user = [
    `Student level: degree ${b.degree ?? "unknown"}, ${b.year ?? "year unknown"}, assessment ${b.assessment_score ?? "unknown"}/100, English ${b.english_level ?? "unknown"}.`,
    away.length
      ? `Away: ${away.map((x) => `${x.starts_on} to ${x.ends_on}`).join("; ")} (${awayDays} days in all). The plan's dates shift later by this much for this student.`
      : `Away: not away.`,
    `Batch plan (${base.units.length} ${base.cadence} units):`,
    ...base.units.map((u) => `${u.seq}. [${u.moduleTitle}] ${u.title}: ${u.topics.join("; ")}`),
  ].join("\n");

  const out = await structured({
    job: "plan_adjust", profileId, promptVersion: ADJUST_PROMPT, system: ADJUST_SYSTEM, user, schema: AdjustOut,
    maxTokens: 16000, effort: "low", sessionRef: `student-plan:${batch.id}`,
  });
  return savePlan({
    batchId: batch.id, studentId, cadence: base.cadence, startsOn: base.startsOn, source: "adjusted",
    summary: out.summary, profileId, units: fitCount(out.units, base.units.length),
  });
}

/** The model is asked for an exact count; this makes sure of it either way. */
function fitCount<T extends { title: string }>(units: T[], count: number): T[] {
  if (units.length === count) return units;
  if (units.length > count) return units.slice(0, count);
  const last = units.at(-1);
  const pad = Array.from({ length: count - units.length }, (_, i) => ({
    ...(last as T), title: `Revision and practice ${i + 1}`,
  }));
  return [...units, ...pad];
}

type NewUnit = z.infer<typeof Unit> & { change_note?: string };

async function savePlan(p: {
  batchId: string; studentId: string | null; cadence: Cadence; startsOn: string; source: string;
  summary: string; profileId: string; units: NewUnit[];
}) {
  const supabase = await createClient();
  // Retire any earlier draft for the same batch or student; approved plans stay until the new one is approved.
  let old = supabase.from("learning_plan").update({ status: "archived" }).eq("batch_id", p.batchId).eq("status", "draft");
  old = p.studentId ? old.eq("student_id", p.studentId) : old.is("student_id", null);
  await old;

  const { data: plan, error } = await supabase.from("learning_plan").insert({
    batch_id: p.batchId, student_id: p.studentId, cadence: p.cadence, starts_on: p.startsOn,
    status: "draft", source: p.source, summary: p.summary.slice(0, 2000), created_by: p.profileId,
    prompt_version: p.source === "adjusted" ? ADJUST_PROMPT : p.source === "template" ? null : PLAN_PROMPT,
  }).select("id").single();
  if (error) {
    throw new Error(error.code === "23505"
      ? "Someone else just created a draft. Reload the page to see it."
      : `Couldn't save the plan (${error.code})`);
  }
  const { error: unitErr } = await supabase.from("plan_unit").insert(p.units.map((u, i) => ({
    plan_id: plan.id, seq: i + 1, title: u.title.slice(0, 160), module_title: u.module_title?.slice(0, 160) ?? null,
    topics: u.topics.slice(0, 8), outcomes: u.outcomes.slice(0, 5), tips: u.tips?.slice(0, 1000) || null,
    change_note: u.change_note?.slice(0, 300) || null,
  })));
  if (unitErr) throw new Error(`Couldn't save the plan's units (${unitErr.code})`);
  return plan.id;
}
