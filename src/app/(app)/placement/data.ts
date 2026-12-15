import { nowMs, visibleBatches, type BatchRow } from "@/lib/data";
import { batchReport, type BatchReport } from "@/lib/report";
import { placementInterviews, type PlacementInterview } from "@/lib/tracking";

type Search = Record<string, string | string[] | undefined>;
const str = (v: unknown) => (typeof v === "string" ? v : "");

export type PlacementData = {
  now: number;
  allBatches: BatchRow[];
  partners: string[];
  programmes: [string, string][];
  filters: { partner: string; programme: string; batch: string };
  reports: BatchReport[];
  lines: BatchReport["lines"];
  /** Job interviews of the students in the filtered batches. */
  interviews: PlacementInterview[];
  /** Same page or the other placement page, keeping the filters. */
  href: (path: string, extra?: Record<string, string>) => string;
};

/**
 * What both placement pages need: the batches the filters pick, every student
 * in them (alumni included, since placement often follows the course), and
 * their job interviews.
 */
export async function loadPlacement(sp: Search): Promise<PlacementData> {
  const filters = { partner: str(sp.partner), programme: str(sp.programme), batch: str(sp.batch) };
  const now = await nowMs();
  const [allBatches, allInterviews] = await Promise.all([visibleBatches(), placementInterviews()]);
  const partners = [...new Set(allBatches.map((b) => b.partnerName))].sort();
  const programmes = [...new Map(allBatches.flatMap((b) => b.programmeList.map((p) => [p.id, `${p.code} · ${p.title}`] as const))).entries()];
  const batches = allBatches.filter((b) => (!filters.batch || b.id === filters.batch)
    && (!filters.partner || b.partnerName === filters.partner) && (!filters.programme || b.programmeIds.includes(filters.programme)));
  const reports = (await Promise.all(batches.map((b) => batchReport(b, now, { includeCompleted: true }))))
    .filter((r): r is BatchReport => !!r && r.lines.length > 0)
    .sort((a, b) => a.partnerName.localeCompare(b.partnerName) || a.batchName.localeCompare(b.batchName));
  const lines = reports.flatMap((r) => r.lines);
  const filtered = batches.length < allBatches.length;
  const ids = new Set(lines.map((l) => l.student.studentId));
  const interviews = filtered ? allInterviews.filter((i) => ids.has(i.studentId)) : allInterviews;
  const href = (path: string, extra: Record<string, string> = {}) => {
    const q = new URLSearchParams(Object.entries({ ...filters, ...extra }).filter(([, v]) => v));
    return `${path}${q.size ? `?${q}` : ""}`;
  };
  return { now, allBatches, partners, programmes, filters, reports, lines, interviews, href };
}

/** Month of a timestamp in India time, "YYYY-MM". */
export const istMonth = (ms: number) => new Date(ms + 5.5 * 3600_000).toISOString().slice(0, 7);

/** An offer or placement that placement, ops or a founder still has to confirm. */
export const awaitingConfirmation = (i: PlacementInterview) => (i.stage === "offer" || i.stage === "placed") && !i.confirmed;
