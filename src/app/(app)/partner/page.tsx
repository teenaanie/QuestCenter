import type { Metadata } from "next";
import { requireRole } from "@/lib/session";
import { visibleBatches, visibleStudents, formatDate } from "@/lib/data";
import { myPartnerLevel } from "@/lib/access";
import { placementInterviews } from "@/lib/tracking";
import { StudentsTable } from "../students-table";
import { InterviewLog } from "../placement/interview-log";
import { StatTiles } from "../stat-tiles";
import { batchSummary } from "@/lib/dashboard";

export const metadata: Metadata = { title: "Dashboard" };

// Everything here depends on who is signed in, so there is no shared shell to
// prefetch; the page renders per request (loading.tsx covers the wait).
export const instant = false;

export default async function PartnerHome() {
  const me = await requireRole("partner");
  const [batches, students, alumni, jobs, level, summary] = await Promise.all([
    visibleBatches(), visibleStudents(), visibleStudents({ includeCompleted: true }), placementInterviews(), myPartnerLevel(me.profileId),
    batchSummary(),
  ]);
  const ready = students.filter((s) => s.placementReady).length;
  const completed = alumni.filter((s) => s.completed).length;
  const latest = new Map<string, string>();
  for (const j of [...jobs].sort((a, b) => (a.heldOn ?? "").localeCompare(b.heldOn ?? ""))) latest.set(j.studentId, j.stage);
  const placed = [...latest.values()].filter((s) => s === "placed").length;

  return (
    <>
      <h1>Dashboard</h1>
      <StatTiles tiles={[
        { label: "students learning now", value: students.length, hint: `${batches.length} ${batches.length === 1 ? "batch" : "batches"}` },
        { label: "average attendance", value: summary.avgAttendance == null ? "–" : `${summary.avgAttendance}%`, hint: "last 4 weeks", href: "/report",
          tone: summary.avgAttendance != null && summary.avgAttendance < 75 ? "warn" : undefined },
        { label: "students at risk", value: summary.atRisk, hint: "low attendance or missing work", href: "/report", tone: summary.atRisk ? "risk" : undefined },
        { label: "took an English mock interview", value: summary.englishTaken, hint: `of ${summary.students}` },
        { label: "ready for placement", value: ready, tone: "ok" },
        { label: "completed the course", value: completed },
        { label: "job interviews logged", value: jobs.length, href: "#jobs" },
        { label: "placed", value: placed, hint: "latest stage", tone: placed ? "ok" : undefined },
      ]} />
      <h2 style={{ margin: "8px 0 0" }}>Our students</h2>
      {batches.map((b) => (
        <section key={b.id} className="card stack">
          <div>
            <h2>{b.name}</h2>
            <p className="small muted">{b.programmeTitle} · {formatDate(b.startsOn)} to {formatDate(b.endsOn)}</p>
          </div>
          <StudentsTable rows={students.filter((s) => s.batchId === b.id)} linkDetails />
        </section>
      ))}
      <section className="card stack" aria-labelledby="jobs">
        <div>
          <h2 id="jobs">Job interviews</h2>
          <p className="small muted" style={{ margin: 0 }}>
            Real company interviews for your students, including those who have finished the course. What you add stays
            &quot;not confirmed&quot; until the TQC placement team checks it.
          </p>
        </div>
        <InterviewLog rows={jobs} showStudent linkStudents={false} canEdit={level === "admin"}
          students={alumni.map((s) => ({ id: s.studentId, name: s.completed ? `${s.name} (completed)` : s.name }))} />
      </section>
    </>
  );
}
