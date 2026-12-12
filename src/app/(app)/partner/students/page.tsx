import type { Metadata } from "next";
import { requireRole } from "@/lib/session";
import { visibleBatches, visibleStudents, formatDate } from "@/lib/data";
import { myPartnerLevel } from "@/lib/access";
import { placementInterviews } from "@/lib/tracking";
import { StudentsTable } from "../../students-table";
import { InterviewLog } from "../../placement/interview-log";

export const metadata: Metadata = { title: "Our students" };
export const instant = false;

/** A partner's students by batch, and their job interviews. */
export default async function PartnerStudents() {
  const me = await requireRole("partner");
  const [batches, students, alumni, jobs, level] = await Promise.all([
    visibleBatches(), visibleStudents(), visibleStudents({ includeCompleted: true }), placementInterviews(), myPartnerLevel(me.profileId),
  ]);
  return (
    <>
      <h1>Our students</h1>
      {batches.length === 0 && <p className="notice info">No running batches yet.</p>}
      {batches.map((b) => (
        <section key={b.id} className="card stack">
          <div>
            <h2 style={{ margin: 0 }}>{b.name}</h2>
            <p className="small muted" style={{ margin: 0 }}>{b.programmeTitle} · {formatDate(b.startsOn)} to {formatDate(b.endsOn)}</p>
          </div>
          <StudentsTable rows={students.filter((s) => s.batchId === b.id)} linkDetails />
        </section>
      ))}
      <section className="card stack" aria-labelledby="jobs">
        <div>
          <h2 id="jobs" style={{ margin: 0 }}>Job interviews</h2>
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
