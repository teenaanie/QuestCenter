import type { Metadata } from "next";
import { requireRole } from "@/lib/session";
import { visibleStudents } from "@/lib/data";
import { StudentsTable } from "../students-table";
import { ReadyToggle } from "./ready-toggle";
import { InterviewLog } from "./interview-log";
import { placementInterviews, STAGES } from "@/lib/tracking";

export const metadata: Metadata = { title: "Placement" };

// Everything here depends on who is signed in, so there is no shared shell to
// prefetch; the page renders per request (loading.tsx covers the wait).
export const instant = false;

export default async function PlacementHome({ searchParams }: PageProps<"/placement">) {
  await requireRole("placement", "ops", "super_admin");
  const { show } = await searchParams;
  const onlyReady = show === "ready";

  const [all, interviews] = await Promise.all([visibleStudents(), placementInterviews()]);
  const byStage = Object.entries(STAGES).map(([k, v]) => ({ k, v, n: interviews.filter((i) => i.stage === k).length }));
  const rows = onlyReady ? all.filter((s) => s.placementReady) : all;

  return (
    <>
      <h1>Placement</h1>
      <p className="muted">
        {all.filter((s) => s.placementReady).length} of {all.length} students are marked ready for placement.
      </p>
      <section className="card stack">
        <h2>Job interviews</h2>
        <p className="small" style={{ margin: 0 }}>{byStage.map((s) => `${s.v}: ${s.n}`).join(" · ")}</p>
        <InterviewLog rows={interviews} showStudent students={all.map((s) => ({ id: s.studentId, name: s.name }))} />
      </section>
      <h2>Students</h2>
      <nav className="nav" aria-label="Filter">
        <a href="/placement" aria-current={!onlyReady ? "page" : undefined}>All students</a>
        <a href="/placement?show=ready" aria-current={onlyReady ? "page" : undefined}>Ready only</a>
      </nav>
      <section className="card">
        <StudentsTable
          rows={rows}
          showBatch
          action={(r) => <ReadyToggle enrolmentId={r.enrolmentId} ready={r.placementReady} name={r.name} />}
        />
      </section>
    </>
  );
}
