import { createClient } from "@/lib/supabase/server";
import { visibleBatches, nowMs, type BatchRow } from "@/lib/data";
import { batchReport, type BatchReport } from "@/lib/report";

/**
 * The numbers every dashboard shows for the batches the signed-in person can
 * see. Built from the same batch reports as the Reports page, so the two
 * always agree. Access rules decide which batches and students are counted.
 */
export type BatchSummary = {
  batches: BatchRow[];
  reports: BatchReport[];
  students: number;
  avgAttendance: number | null;
  atRisk: number;
  missingWork: number;
  ready: number;
  suggested: number;
  englishTaken: number;
};

export async function batchSummary(opts: { realOnly?: boolean } = {}): Promise<BatchSummary> {
  const [all, now] = await Promise.all([visibleBatches(), nowMs()]);
  const batches = opts.realOnly ? all.filter((b) => !b.isSample) : all;
  const reports = (await Promise.all(batches.map((b) => batchReport(b, now)))).filter((r): r is BatchReport => !!r);
  const lines = reports.flatMap((r) => r.lines);
  const att = lines.map((l) => l.attendance?.percent).filter((v): v is number => typeof v === "number");
  return {
    batches,
    reports,
    students: lines.length,
    avgAttendance: att.length ? Math.round(att.reduce((a, b) => a + b, 0) / att.length) : null,
    atRisk: reports.reduce((n, r) => n + r.atRisk, 0),
    missingWork: lines.reduce((n, l) => n + l.missing, 0),
    ready: lines.filter((l) => l.student.placementReady).length,
    suggested: lines.filter((l) => l.suggested && !l.student.placementReady).length,
    englishTaken: lines.filter((l) => l.bestEnglish != null).length,
  };
}

/** Counts of things waiting for someone, limited by the access rules to what this person can see. */
export async function waitingCounts(profileId: string) {
  const supabase = await createClient();
  const [talk, joins, offers, drafts] = await Promise.all([
    supabase.from("support_request").select("id", { count: "exact", head: true }).in("status", ["sent", "seen"]),
    supabase.from("enrolment").select("id", { count: "exact", head: true }).eq("status", "pending"),
    supabase.from("placement_interview").select("id", { count: "exact", head: true }).in("stage", ["offer", "placed"]).is("confirmed_at", null),
    supabase.from("learning_plan").select("id", { count: "exact", head: true }).eq("status", "draft"),
  ]);
  const mine = await supabase.from("support_request").select("id", { count: "exact", head: true })
    .in("status", ["sent", "seen"]).eq("assigned_to", profileId);
  return {
    talkWaiting: talk.count ?? 0,
    talkMine: mine.count ?? 0,
    joinRequests: joins.count ?? 0,
    offersToConfirm: offers.count ?? 0,
    plansToApprove: drafts.count ?? 0,
  };
}

export const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : "–");
export const rupees = (n: number | null | undefined) => (n == null ? "–" : `₹${Math.round(n).toLocaleString("en-IN")}`);
