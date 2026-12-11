import type { Metadata } from "next";
import { requireRole } from "@/lib/session";
import { visibleBatches, visibleStudents, formatDate } from "@/lib/data";
import { myPartnerLevel } from "@/lib/access";
import { placementInterviews } from "@/lib/tracking";
import { StudentsTable } from "../students-table";
import { InterviewLog } from "../placement/interview-log";

export const metadata: Metadata = { title: "Our students" };

// Everything here depends on who is signed in, so there is no shared shell to
// prefetch; the page renders per request (loading.tsx covers the wait).
export const instant = false;

export default async function PartnerHome() {
  const me = await requireRole("partner");
  const [batches, students, alumni, jobs, level] = await Promise.all([
    visibleBatches(), visibleStudents(), visibleStudents({ includeCompleted: true }), placementInterviews(), myPartnerLevel(me.profileId),
  ]);
  const ready = students.filter((s) => s.placementReady).length;

  return (
    <>
      <h1>Our students</h1>
      <section className="grid cols-3">
        <div className="card"><div className="stat">{students.length}</div><p className="small muted">students in TQC programmes</p></div>
        <div className="card"><div className="stat">{batches.length}</div><p className="small muted">batches</p></div>
        <div className="card"><div className="stat">{ready}</div><p className="small muted">ready for placement</p></div>
      </section>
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
