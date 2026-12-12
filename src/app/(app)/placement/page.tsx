import type { Metadata } from "next";
import { requireRole } from "@/lib/session";
import type { BatchReport } from "@/lib/report";
import { STAGES } from "@/lib/tracking";
import { furthestStage } from "@/lib/stages";
import { ReadyToggle } from "./ready-toggle";
import { loadPlacement } from "./data";
import { ListSearch } from "../list-search";
import { matches, searchText } from "@/lib/list-params";
import { PlacementFilters } from "./filters";

export const metadata: Metadata = { title: "Ready students · Placement" };

// Everything here depends on who is signed in, so there is no shared shell to
// prefetch; the page renders per request (loading.tsx covers the wait).
export const instant = false;


/**
 * Placement's home (journey 4): the numbers that matter, then the students
 * marked ready for placement, by partner and batch. Teachers and founders mark
 * someone ready; "Suggested" means they meet the thresholds in Settings.
 * Students not marked ready are on a separate, read-only view.
 */
export default async function PlacementHome({ searchParams }: PageProps<"/placement">) {
  const me = await requireRole("placement", "ops", "super_admin");
  const sp = await searchParams;
  const notReadyView = sp.view === "not-ready";
  const d = await loadPlacement(sp);
  const q = searchText(sp);
  const hit = (l: BatchReport["lines"][number]) => matches(q, l.student.name, l.student.email);
  const founder = me.role === "super_admin";

  const ready = d.lines.filter((l) => l.student.placementReady);
  const notReady = d.lines.filter((l) => !l.student.placementReady);
  const suggested = notReady.filter((l) => l.suggested);
  const byStudent = new Map<string, { stage: string; heldOn: string }[]>();
  for (const i of d.interviews) byStudent.set(i.studentId, [...(byStudent.get(i.studentId) ?? []), { stage: i.stage, heldOn: i.heldOn }]);
  const furthest = new Map([...byStudent].map(([id, list]) => [id, { n: list.length, stage: furthestStage(list) ?? "" }]));

  const lineRow = (l: BatchReport["lines"][number], toggle: boolean) => {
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
        {toggle && <td><ReadyToggle enrolmentId={l.student.enrolmentId} ready={l.student.placementReady} name={l.student.name} suggested={l.suggested} /></td>}
      </tr>
    );
  };
  const table = (lines: BatchReport["lines"], toggle: boolean) => (
    <div className="table-wrap">
      <table className="table">
        <thead><tr><th>Student</th><th>Attendance</th><th>Assignments</th><th>Plan</th><th>English</th><th>Technical</th><th>Job interviews (furthest stage)</th>{toggle && <th></th>}</tr></thead>
        <tbody>{lines.map((l) => lineRow(l, toggle))}</tbody>
      </table>
    </div>
  );

  return (
    <>
      <h1>{notReadyView ? "Students not yet marked ready" : "Ready students"}</h1>
      <PlacementFilters d={d} keep={notReadyView ? { view: "not-ready" } : undefined} />
      <div className="card list-filters">
        <ListSearch value={q} label="Student name or email" placeholder="Type part of a name or email" />
      </div>
      <nav className="nav" aria-label="Placement pages">
        <a href={d.href("/placement")} aria-current={!notReadyView ? "page" : undefined}>Ready students ({ready.length})</a>
        <a href={d.href("/placement", { view: "not-ready" })} aria-current={notReadyView ? "page" : undefined}>Not yet ready ({notReady.length}, {suggested.length} suggested)</a>
        <a href={d.href("/placement/interviews")}>Job interviews and offers</a>
      </nav>

      {notReadyView ? (
        <>
          <p className="muted">Read-only. The student&apos;s teacher or a founder marks someone ready; suggested students are listed first.</p>
          {notReady.length === 0
            ? <p className="muted">Everyone in these batches is marked ready.</p>
            : table([...suggested, ...notReady.filter((l) => !l.suggested)].filter(hit), false)}
        </>
      ) : (
        <>
          {d.reports.length === 0 && <p className="muted">{d.allBatches.length ? "No students match these filters." : "No students in any batch yet."}</p>}
          {d.reports.length > 0 && ready.length === 0 && <p className="muted">Nobody is marked ready for placement yet. Teachers and founders mark students ready.</p>}
          {d.reports.map((r) => {
            const lines = r.lines.filter((l) => l.student.placementReady && hit(l));
            if (!lines.length) return null;
            return (
              <section key={r.batchId} className="card stack">
                <h2 style={{ margin: 0 }}>{r.partnerName} › <a href={`/batch/${r.batchId}`}>{r.batchName}</a></h2>
                <p className="small muted" style={{ margin: 0 }}>{lines.length} of {r.lines.length} ready for placement</p>
                {table(lines, founder)}
              </section>
            );
          })}
        </>
      )}
    </>
  );
}
