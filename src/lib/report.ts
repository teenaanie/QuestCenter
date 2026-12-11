import "server-only";
import { createClient } from "@/lib/supabase/server";
import { visibleStudents, type StudentRow } from "@/lib/data";
import { getBatch, loadPlan } from "@/lib/plans";
import { pace, todayIST, type Pace } from "@/lib/schedule";
import { getSetting } from "@/lib/data";
import { attendanceByStudent, attendanceThreshold, courseworkForBatch, submissionLabel, type AttendanceStat } from "@/lib/tracking";

/**
 * Numbers for the weekly reports and dashboards (PRD §6.12), one batch at a
 * time. Everything is read as the signed-in person, so a partner only ever
 * gets their own students and a teacher only their own batches.
 */

export type StudentLine = {
  student: StudentRow;
  attendance: AttendanceStat | null;
  missing: number;
  handedIn: number;
  due: number;
  avgScorePct: number | null;
  pace: Pace | null;
  bestEnglish: number | null;
  risks: string[];
};

export type BatchReport = {
  batchId: string;
  batchName: string;
  partnerName: string;
  planApproved: boolean;
  unitsInPlan: number;
  lines: StudentLine[];
  avgAttendance: number | null;
  completionPct: number | null;
  atRisk: number;
  threshold: number;
};

const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);

export async function batchReport(row: { id: string; partnerName: string }, nowMs: number): Promise<BatchReport | null> {
  const batchId = row.id;
  const batch = await getBatch(batchId);
  if (!batch) return null;
  const supabase = await createClient();
  const [students, attendance, threshold, { items, subs }, plan, behindWeeks] = await Promise.all([
    visibleStudents({ batchId }),
    attendanceByStudent(batchId),
    attendanceThreshold(),
    courseworkForBatch(batchId),
    loadPlan(batch, { which: "approved" }),
    getSetting<number>("plan.behind_threshold_weeks", 2),
  ]);
  const ids = students.map((s) => s.studentId);

  // Plan progress for everyone in one read, measured against the batch plan.
  const done = new Map<string, number>();
  if (plan && ids.length) {
    const { data } = await supabase.from("plan_progress").select("student_id, unit_id, status")
      .in("unit_id", plan.units.map((u) => u.id)).eq("status", "done").limit(10000);
    for (const r of data ?? []) done.set(r.student_id, (done.get(r.student_id) ?? 0) + 1);
  }
  const slots = plan?.units.map((u) => u.slot) ?? [];
  const today = todayIST();

  const english = new Map<string, number>();
  if (ids.length) {
    const { data } = await supabase.from("interview_session").select("student_id, percent")
      .eq("kind", "english").eq("state", "scored").in("student_id", ids).limit(2000);
    for (const r of data ?? []) if (r.percent != null) english.set(r.student_id, Math.max(english.get(r.student_id) ?? 0, r.percent));
  }

  const lines: StudentLine[] = students.map((s) => {
    let missing = 0, handedIn = 0, due = 0;
    const scores: number[] = [];
    for (const c of items) {
      const sub = subs.get(`${c.id}:${s.studentId}`) ?? null;
      const isDue = c.dueAt != null && Date.parse(c.dueAt) < nowMs;
      if (isDue) due++;
      const l = submissionLabel(sub, c.dueAt, nowMs);
      if (l.tone === "risk") missing++;
      if (sub && (sub.state === "turned_in" || sub.state === "returned")) handedIn++;
      if (sub?.grade != null && c.maxPoints) scores.push((100 * sub.grade) / c.maxPoints);
    }
    const att = attendance.get(s.studentId) ?? null;
    const p = plan ? pace(slots, done.get(s.studentId) ?? 0, today, plan.cadence, behindWeeks) : null;
    const risks: string[] = [];
    if (att?.percent != null && att.percent < threshold) risks.push(`attendance ${att.percent}%`);
    if (missing > 0) risks.push(`${missing} missing`);
    if (p?.atRisk) risks.push(`${p.unitsBehind} behind plan`);
    return { student: s, attendance: att, missing, handedIn, due, avgScorePct: avg(scores), pace: p,
      bestEnglish: english.get(s.studentId) ?? null, risks };
  });

  const dueTotal = lines.reduce((a, l) => a + l.due, 0);
  const handedTotal = lines.reduce((a, l) => a + Math.min(l.handedIn, l.due), 0);
  return {
    batchId, batchName: batch.name, partnerName: row.partnerName, planApproved: !!plan, unitsInPlan: plan?.units.length ?? 0,
    lines,
    avgAttendance: avg(lines.flatMap((l) => (l.attendance?.percent != null ? [l.attendance.percent] : []))),
    completionPct: dueTotal ? Math.round((100 * handedTotal) / dueTotal) : null,
    atRisk: lines.filter((l) => l.risks.length > 0).length,
    threshold,
  };
}

/** One suggestion for a student, in plain words, from their own numbers. */
export function focusFor(l: StudentLine): string {
  if (l.attendance?.percent != null && l.attendance.percent < 60) return "Come to every class this week. Missing classes is the biggest thing holding you back right now.";
  if (l.missing > 0) return `Hand in your ${l.missing === 1 ? "missing assignment" : `${l.missing} missing assignments`}. Ask the tutor if you are stuck.`;
  if (l.pace?.atRisk) return `Catch up on your plan: you are ${l.pace.unitsBehind} ${l.pace.unitsBehind === 1 ? "unit" : "units"} behind.`;
  if (l.bestEnglish == null) return "Try a practice English interview. It takes 15 minutes and shows you exactly what to work on.";
  if (l.bestEnglish < 50) return "Practise speaking: answer each question with one reason and one example.";
  return "You are doing well. Keep going, and help a classmate who is behind.";
}
