import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getSetting } from "@/lib/data";

/**
 * Attendance, assignments and the placement interview log (migration 0007).
 * Every read runs as the signed-in person, so the access rules decide what
 * comes back.
 */

export type AttendanceStat = { sessions: number; attended: number; percent: number | null };

export async function attendanceThreshold(): Promise<number> {
  return getSetting<number>("attendance.threshold_percent", 75);
}

/** Rolling-window attendance per student in a batch (default last 4 weeks). */
export async function attendanceByStudent(batchId: string): Promise<Map<string, AttendanceStat>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("attendance_summary", { p_batch: batchId });
  if (error) throw new Error(`Couldn't load attendance (${error.code})`);
  return new Map(((data ?? []) as { student_id: string; sessions: number; attended: number; percent: number | null }[])
    .map((r) => [r.student_id, { sessions: r.sessions, attended: r.attended, percent: r.percent }]));
}

export type Coursework = {
  id: string; title: string; kind: string; dueAt: string | null; maxPoints: number | null; source: string; link: string | null;
};
export type Submission = { state: "assigned" | "turned_in" | "returned" | "missing"; grade: number | null; late: boolean };

export async function courseworkForBatch(batchId: string): Promise<{ items: Coursework[]; subs: Map<string, Submission> }> {
  const supabase = await createClient();
  const { data: cw, error } = await supabase.from("coursework")
    .select("id, title, kind, due_at, max_points, source, link").eq("batch_id", batchId).order("due_at", { ascending: true }).limit(100);
  if (error) throw new Error(`Couldn't load assignments (${error.code})`);
  const items = (cw ?? []).map((c) => ({ id: c.id, title: c.title, kind: c.kind, dueAt: c.due_at, maxPoints: c.max_points, source: c.source, link: c.link }));
  const subs = new Map<string, Submission>();
  if (items.length) {
    const { data: s } = await supabase.from("submission").select("coursework_id, student_id, state, grade, late")
      .in("coursework_id", items.map((i) => i.id)).limit(5000);
    for (const r of s ?? []) subs.set(`${r.coursework_id}:${r.student_id}`, { state: r.state, grade: r.grade, late: r.late });
  }
  return { items, subs };
}

/** A student's own assignments: what is due next and what was scored. */
export async function myAssignments(batchId: string, studentId: string) {
  const { items, subs } = await courseworkForBatch(batchId);
  return items.map((c) => ({ ...c, sub: subs.get(`${c.id}:${studentId}`) ?? null }));
}

export function submissionLabel(s: Submission | null, dueAt: string | null, nowMs: number): { text: string; tone: "" | "ok" | "warn" | "risk" } {
  if (!s || s.state === "assigned") {
    if (dueAt && Date.parse(dueAt) < nowMs) return { text: "Missing", tone: "risk" };
    return { text: "To do", tone: "" };
  }
  if (s.state === "missing") return { text: "Missing", tone: "risk" };
  if (s.state === "turned_in") return { text: s.late ? "Handed in late" : "Handed in", tone: s.late ? "warn" : "ok" };
  return { text: s.late ? "Marked (late)" : "Marked", tone: "ok" };
}

export const STAGES = {
  applied: "Applied",
  interviewed: "Interviewed",
  next_round: "Next round",
  offer: "Offer",
  placed: "Placed (joined)",
  declined: "Offer declined",
  not_selected: "Not selected",
  offer_withdrawn: "Offer withdrawn",
  left_job: "Left the job",
} as const;
/** Stages that carry salary and joining details. */
export const OFFER_STAGES = new Set(["offer", "placed", "declined", "offer_withdrawn", "left_job"]);
export type Stage = keyof typeof STAGES;

export type PlacementInterview = {
  id: string; studentId: string; studentName: string; company: string; roleTitle: string | null;
  heldOn: string; stage: Stage; notes: string | null;
  salary: number | null; joiningOn: string | null; confirmed: boolean;
};

export async function placementInterviews(opts: { studentId?: string } = {}): Promise<PlacementInterview[]> {
  const supabase = await createClient();
  let q = supabase.from("placement_interview")
    .select("id, student_id, company, role_title, held_on, stage, notes, monthly_salary_inr, joining_on, confirmed_at, student:student_id(full_name)")
    .order("held_on", { ascending: false }).limit(300);
  if (opts.studentId) q = q.eq("student_id", opts.studentId);
  const { data, error } = await q;
  if (error) throw new Error(`Couldn't load interviews (${error.code})`);
  return (data ?? []).map((r) => {
    const s = (Array.isArray(r.student) ? r.student[0] : r.student) as { full_name: string } | null;
    return { id: r.id, studentId: r.student_id, studentName: s?.full_name ?? "", company: r.company, roleTitle: r.role_title,
      heldOn: r.held_on, stage: (r.stage === "joined" ? "placed" : r.stage) as Stage, notes: r.notes,
      salary: r.monthly_salary_inr, joiningOn: r.joining_on, confirmed: r.confirmed_at != null };
  });
}
