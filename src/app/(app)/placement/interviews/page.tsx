import type { Metadata } from "next";
import { requireRole } from "@/lib/session";
import { STAGES } from "@/lib/tracking";
import { InterviewLog, AddJobInterview } from "../interview-log";
import { awaitingConfirmation, loadPlacement } from "../data";
import { PlacementFilters } from "../filters";
import { PAGE, searchText, pageOf, matches, pageHref, clearHref } from "@/lib/list-params";
import { ListSearch } from "../../list-search";
import { ListFoot } from "../../list-more";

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
  const search = searchText(sp);
  const pg = pageOf(sp);
  const picked = (unconfirmed ? d.interviews.filter(awaitingConfirmation) : d.interviews)
    .filter((i) => matches(search, i.studentName, i.company, i.roleTitle));
  const rows = picked.slice(pg.from, pg.from + PAGE);
  const hasNext = picked.length > pg.from + PAGE;
  const byStage = Object.entries(STAGES).map(([k, v]) => ({ v, n: d.interviews.filter((i) => i.stage === k).length })).filter((s) => s.n);
  const awaiting = d.interviews.filter(awaitingConfirmation).length;

  const students = d.lines.map((l) => ({ id: l.student.studentId, name: l.student.name, detail: `${l.student.email} · ${l.student.batchName}` }));
  return (
    <>
      <p className="small"><a href={d.href("/placement")}>← Ready students</a></p>
      <h1>Job interviews and offers</h1>
      {byStage.length > 0 && <p className="small muted">{byStage.map((s) => `${s.v}: ${s.n}`).join(" · ")}</p>}
      <PlacementFilters d={d} keep={unconfirmed ? { show: "unconfirmed" } : undefined} />
      <div className="card list-filters">
        <ListSearch value={search} label="Student, company or role" placeholder="Type part of a student's name or a company" />
      </div>
      <nav className="nav" aria-label="Filter interviews">
        <a href={d.href("/placement/interviews")} aria-current={!unconfirmed ? "page" : undefined}>All ({d.interviews.length})</a>
        <a href={d.href("/placement/interviews", { show: "unconfirmed" })} aria-current={unconfirmed ? "page" : undefined}>Offers to confirm ({awaiting})</a>
      </nav>
      <section className="card stack">
        <div className="list-head">
          <h2 style={{ margin: 0 }}>{unconfirmed ? "Offers to confirm" : "Pipeline"}</h2>
          <div className="list-head-actions">
            <a className="btn secondary" href="/placement/interviews/export" download>Download CSV</a>
            <AddJobInterview students={students} />
          </div>
        </div>
        {unconfirmed && rows.length === 0
          ? <p className="muted" style={{ margin: 0 }}>No offers waiting for confirmation.</p>
          : <InterviewLog rows={rows} showStudent canConfirm hideAdd students={students} />}
        {(search || pg.page > 1 || hasNext) && (
          <ListFoot page={pg.page} shown={rows.length} hasNext={hasNext} prevHref={pageHref("/placement/interviews", sp, pg.page - 1)} nextHref={pageHref("/placement/interviews", sp, pg.page + 1)}
            searching={!!search} clearHref={clearHref("/placement/interviews", sp)} />
        )}
      </section>
    </>
  );
}
