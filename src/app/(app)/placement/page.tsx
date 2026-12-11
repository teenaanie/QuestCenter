import type { Metadata } from "next";
import { requireRole } from "@/lib/session";
import { nowMs, visibleBatches } from "@/lib/data";
import { batchReport, type BatchReport } from "@/lib/report";
import { ReadyToggle } from "./ready-toggle";
import { InterviewLog } from "./interview-log";
import { placementInterviews, STAGES } from "@/lib/tracking";

export const metadata: Metadata = { title: "Placement" };

// Everything here depends on who is signed in, so there is no shared shell to
// prefetch; the page renders per request (loading.tsx covers the wait).
export const instant = false;

/**
 * Placement, by partner and batch (journey 4). Placement and ops read; the
 * student's teacher or a founder marks someone ready. "Suggested" means the
 * student meets the thresholds in Settings; a person still decides.
 */
export default async function PlacementHome({ searchParams }: PageProps<"/placement">) {
  const me = await requireRole("placement", "ops", "super_admin");
  const { show, batch: onlyBatch } = await searchParams;
  const onlyReady = show === "ready";
  const now = await nowMs();

  const [batches, interviews] = await Promise.all([visibleBatches(), placementInterviews()]);
  const reports = (await Promise.all(batches.filter((b) => !onlyBatch || b.id === onlyBatch).map((b) => batchReport(b, now))))
    .filter((r): r is BatchReport => !!r && r.lines.length > 0)
    .sort((a, b) => a.partnerName.localeCompare(b.partnerName) || a.batchName.localeCompare(b.batchName));
  const furthest = new Map<string, { n: number; stage: string }>();
  for (const i of interviews) {
    const f = furthest.get(i.studentId);
    furthest.set(i.studentId, { n: (f?.n ?? 0) + 1, stage: f?.stage ?? i.stage });
  }
  const all = reports.flatMap((r) => r.lines);
  const ready = all.filter((l) => l.student.placementReady).length;
  const suggested = all.filter((l) => !l.student.placementReady && l.suggested).length;
  const byStage = Object.entries(STAGES).map(([k, v]) => ({ k, v, n: interviews.filter((i) => i.stage === k).length })).filter((s) => s.n);
  const founder = me.role === "super_admin";

  return (
    <>
      <h1>Placement</h1>
      <p className="muted">
        {ready} of {all.length} students are marked ready for placement.
        {suggested > 0 && ` ${suggested} more meet the suggested thresholds.`} Teachers and founders mark students ready.
      </p>
      <nav className="nav" aria-label="Filter">
        <a href="/placement" aria-current={!onlyReady ? "page" : undefined}>All students</a>
        <a href="/placement?show=ready" aria-current={onlyReady ? "page" : undefined}>Ready only</a>
      </nav>

      {reports.length === 0 && <p className="muted">No students in any batch yet.</p>}
      {reports.map((r) => {
        const lines = onlyReady ? r.lines.filter((l) => l.student.placementReady) : r.lines;
        const n = r.lines.filter((l) => l.student.placementReady).length;
        return (
          <section key={r.batchId} className="card stack">
            <h2 style={{ margin: 0 }}>{r.partnerName} › <a href={`/batch/${r.batchId}`}>{r.batchName}</a></h2>
            <p className="small muted" style={{ margin: 0 }}>{n} of {r.lines.length} ready for placement</p>
            {lines.length === 0 ? <p className="muted" style={{ margin: 0 }}>Nobody marked ready in this batch yet.</p> : (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Student</th><th>Attendance</th><th>Assignments</th><th>Plan</th><th>English</th><th>Technical</th><th>Job interviews</th>{founder && <th></th>}</tr></thead>
                  <tbody>
                    {lines.map((l) => {
                      const j = furthest.get(l.student.studentId);
                      return (
                        <tr key={l.student.enrolmentId}>
                          <td>
                            <a href={`/placement/student/${l.student.studentId}`}>{l.student.name}</a>
                            <div>
                              {l.student.placementReady
                                ? <span className="chip ok">Ready for placement</span>
                                : l.suggested ? <span className="chip warn" title="Meets the thresholds in Settings">Suggested</span> : null}
                            </div>
                          </td>
                          <td className="small">{l.attendance?.percent != null ? `${l.attendance.percent}%` : "–"}</td>
                          <td className="small">{l.due ? `${Math.min(l.handedIn, l.due)}/${l.due}` : "–"}{l.avgScorePct != null && ` · avg ${l.avgScorePct}%`}</td>
                          <td className="small">{l.pace ? (l.pace.unitsBehind > 0 ? <span className={l.pace.atRisk ? "chip risk" : ""}>{l.pace.unitsBehind} behind</span> : l.pace.label === "ahead" ? "Ahead" : "On track") : "–"}</td>
                          <td className="small">{l.bestEnglish != null ? `${l.bestEnglish}%${l.bestLevel ? ` · ${l.bestLevel}` : ""}` : "–"}</td>
                          <td className="small">{l.latestTechnical != null ? `${l.latestTechnical}%` : "–"}</td>
                          <td className="small">{j ? `${j.n} · ${STAGES[j.stage as keyof typeof STAGES] ?? j.stage}` : "–"}</td>
                          {founder && <td><ReadyToggle enrolmentId={l.student.enrolmentId} ready={l.student.placementReady} name={l.student.name} suggested={l.suggested} /></td>}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })}

      <section className="card stack">
        <h2>Job interviews</h2>
        {byStage.length > 0 && <p className="small" style={{ margin: 0 }}>{byStage.map((s) => `${s.v}: ${s.n}`).join(" · ")}</p>}
        <InterviewLog rows={interviews} showStudent canConfirm students={all.map((l) => ({ id: l.student.studentId, name: l.student.name }))} />
      </section>
    </>
  );
}
