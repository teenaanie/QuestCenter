import type { Metadata } from "next";
import { requireRole } from "@/lib/session";
import { nowMs, visibleBatches } from "@/lib/data";
import { batchReport, type BatchReport } from "@/lib/report";
import { ReadyToggle } from "./ready-toggle";
import { InterviewLog } from "./interview-log";
import { placementInterviews, STAGES } from "@/lib/tracking";
import { furthestStage } from "@/lib/stages";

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
  const sp = await searchParams;
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  const onlyReady = sp.show === "ready";
  const onlyBatch = str(sp.batch), onlyPartner = str(sp.partner), onlyProgramme = str(sp.programme);
  const now = await nowMs();

  const [allBatches, interviews] = await Promise.all([visibleBatches(), placementInterviews()]);
  const partners = [...new Set(allBatches.map((b) => b.partnerName))].sort();
  const programmes = [...new Map(allBatches.map((b) => [b.programmeId, `${b.programmeCode} · ${b.programmeTitle}`])).entries()];
  const batches = allBatches.filter((b) => (!onlyBatch || b.id === onlyBatch)
    && (!onlyPartner || b.partnerName === onlyPartner) && (!onlyProgramme || b.programmeId === onlyProgramme));
  // Alumni stay here: placement often happens after the course ends.
  const reports = (await Promise.all(batches.map((b) => batchReport(b, now, { includeCompleted: true }))))
    .filter((r): r is BatchReport => !!r && r.lines.length > 0)
    .sort((a, b) => a.partnerName.localeCompare(b.partnerName) || a.batchName.localeCompare(b.batchName));
  const byStudent = new Map<string, { stage: string; heldOn: string }[]>();
  for (const i of interviews) byStudent.set(i.studentId, [...(byStudent.get(i.studentId) ?? []), { stage: i.stage, heldOn: i.heldOn }]);
  const furthest = new Map([...byStudent].map(([id, list]) => [id, { n: list.length, stage: furthestStage(list) ?? "" }]));
  const keep = (extra: Record<string, string>) => {
    const q = new URLSearchParams(Object.entries({ partner: onlyPartner, programme: onlyProgramme, batch: onlyBatch, ...extra }).filter(([, v]) => v));
    return `/placement${q.size ? `?${q}` : ""}`;
  };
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
      <form className="card small" aria-label="Filter students" style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "end" }}>
        {onlyReady && <input type="hidden" name="show" value="ready" />}
        <label>Partner <select name="partner" defaultValue={onlyPartner}>
          <option value="">All</option>
          {partners.map((p) => <option key={p} value={p}>{p}</option>)}
        </select></label>
        <label>Programme <select name="programme" defaultValue={onlyProgramme}>
          <option value="">All</option>
          {programmes.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select></label>
        <label>Batch <select name="batch" defaultValue={onlyBatch}>
          <option value="">All</option>
          {allBatches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select></label>
        <button className="btn secondary" type="submit">Show</button>
      </form>
      <nav className="nav" aria-label="Filter">
        <a href={keep({})} aria-current={!onlyReady ? "page" : undefined}>All students</a>
        <a href={keep({ show: "ready" })} aria-current={onlyReady ? "page" : undefined}>Ready only</a>
      </nav>

      {reports.length === 0 && <p className="muted">{batches.length < allBatches.length ? "No students match these filters." : "No students in any batch yet."}</p>}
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
                  <thead><tr><th>Student</th><th>Attendance</th><th>Assignments</th><th>Plan</th><th>English</th><th>Technical</th><th>Job interviews (furthest stage)</th>{founder && <th></th>}</tr></thead>
                  <tbody>
                    {lines.map((l) => {
                      const j = furthest.get(l.student.studentId);
                      return (
                        <tr key={l.student.enrolmentId}>
                          <td>
                            <a href={`/placement/student/${l.student.studentId}`}>{l.student.name}</a>
                            <div>
                              {l.student.completed && <span className="chip">Completed</span>}{" "}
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
        <InterviewLog rows={batches.length < allBatches.length ? interviews.filter((i) => all.some((l) => l.student.studentId === i.studentId)) : interviews} showStudent canConfirm students={all.map((l) => ({ id: l.student.studentId, name: l.student.name }))} />
      </section>
    </>
  );
}
