import type { Metadata } from "next";
import { requireRole } from "@/lib/session";
import { STAGES } from "@/lib/tracking";
import { InterviewLog } from "../interview-log";
import { awaitingConfirmation, loadPlacement } from "../data";
import { PlacementFilters } from "../filters";

export const metadata: Metadata = { title: "Job interviews and offers · Placement" };
export const instant = false;

/**
 * The job-interview pipeline: every company interview of the students in the
 * chosen batches, with stages, offers and salaries. Placement, ops and founders
 * confirm offers here. `?show=unconfirmed` lists only offers still to confirm.
 */
export default async function PlacementInterviews({ searchParams }: PageProps<"/placement/interviews">) {
  await requireRole("placement", "ops", "super_admin");
  const sp = await searchParams;
  const unconfirmed = sp.show === "unconfirmed";
  const d = await loadPlacement(sp);
  const rows = unconfirmed ? d.interviews.filter(awaitingConfirmation) : d.interviews;
  const byStage = Object.entries(STAGES).map(([k, v]) => ({ v, n: d.interviews.filter((i) => i.stage === k).length })).filter((s) => s.n);
  const awaiting = d.interviews.filter(awaitingConfirmation).length;

  return (
    <>
      <p className="small"><a href={d.href("/placement")}>← Ready students</a></p>
      <h1>Job interviews and offers</h1>
      {byStage.length > 0 && <p className="small muted">{byStage.map((s) => `${s.v}: ${s.n}`).join(" · ")}</p>}
      <PlacementFilters d={d} keep={unconfirmed ? { show: "unconfirmed" } : undefined} />
      <nav className="nav" aria-label="Filter interviews">
        <a href={d.href("/placement/interviews")} aria-current={!unconfirmed ? "page" : undefined}>All ({d.interviews.length})</a>
        <a href={d.href("/placement/interviews", { show: "unconfirmed" })} aria-current={unconfirmed ? "page" : undefined}>Offers to confirm ({awaiting})</a>
      </nav>
      <section className="card stack">
        <h2 style={{ margin: 0 }}>{unconfirmed ? "Offers to confirm" : "Pipeline"}</h2>
        {unconfirmed && rows.length === 0
          ? <p className="muted" style={{ margin: 0 }}>No offers waiting for confirmation.</p>
          : <InterviewLog rows={rows} showStudent canConfirm students={d.lines.map((l) => ({ id: l.student.studentId, name: l.student.name }))} />}
      </section>
    </>
  );
}
