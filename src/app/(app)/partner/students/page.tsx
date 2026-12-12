import type { Metadata } from "next";
import { requireRole } from "@/lib/session";
import { visibleBatches, visibleStudents, formatDate } from "@/lib/data";
import { myPartnerLevel } from "@/lib/access";
import { placementInterviews } from "@/lib/tracking";
import { matches, searchText } from "@/lib/list-params";
import { StudentsTable } from "../../students-table";
import { InterviewLog, AddJobInterview } from "../../placement/interview-log";
import { ListHead } from "../../form-dialog";
import { ListSearch } from "../../list-search";
import { AddStudentAnyBatch } from "../../add-student-form";

export const metadata: Metadata = { title: "Our students" };
export const instant = false;

/** A partner's students by batch, and (second tab) their job interviews. Both searchable. */
export default async function PartnerStudents({ searchParams }: PageProps<"/partner/students">) {
  const me = await requireRole("partner");
  const sp = await searchParams;
  const tab = sp.tab === "jobs" ? "jobs" : "students";
  const q = searchText(sp);
  const [batches, students, alumni, jobs, level] = await Promise.all([
    visibleBatches(), visibleStudents(), visibleStudents({ includeCompleted: true }), placementInterviews(), myPartnerLevel(me.profileId),
  ]);
  const admin = level === "admin";
  const shownStudents = students.filter((s) => matches(q, s.name, s.email));
  const shownJobs = jobs.filter((j) => matches(q, j.studentName, j.company, j.roleTitle));
  const pickable = alumni.map((s) => ({ id: s.studentId, name: s.completed ? `${s.name} (completed)` : s.name, detail: s.email }));

  return (
    <>
      <h1>Our students</h1>
      <nav className="nav" aria-label="Our students">
        <a href="/partner/students" aria-current={tab === "students" ? "page" : undefined}>Students ({students.length})</a>
        <a href="/partner/students?tab=jobs" aria-current={tab === "jobs" ? "page" : undefined}>Job interviews ({jobs.length})</a>
      </nav>
      <div className="card list-filters">
        <ListSearch value={q} label={tab === "jobs" ? "Student, company or role" : "Student name or email"}
          placeholder={tab === "jobs" ? "Type part of a name or a company" : "Type part of a name or email"} />
      </div>

      {tab === "students" ? (
        <>
          {admin && batches.length > 0 && (
            <div className="list-head-actions" style={{ justifyContent: "flex-end" }}>
              <AddStudentAnyBatch batches={batches.map((b) => ({ id: b.id, name: b.name }))} />
            </div>
          )}
          {batches.length === 0 && <p className="notice info">No running batches yet.</p>}
          {q && shownStudents.length === 0 && <p className="muted">No students match &quot;{q}&quot;.</p>}
          {batches.map((b) => {
            const rows = shownStudents.filter((s) => s.batchId === b.id);
            if (q && rows.length === 0) return null;
            return (
              <section key={b.id} className="card stack">
                <div>
                  <h2 style={{ margin: 0 }}>{b.name}</h2>
                  <p className="small muted" style={{ margin: 0 }}>{b.programmeTitle} · {formatDate(b.startsOn)} to {formatDate(b.endsOn)}</p>
                </div>
                <StudentsTable rows={rows} linkDetails />
              </section>
            );
          })}
        </>
      ) : (
        <section className="card stack" aria-labelledby="jobs">
          <ListHead title={<span id="jobs">Job interviews</span>}>
            {admin && <AddJobInterview students={pickable} />}
          </ListHead>
          <p className="small muted" style={{ margin: 0 }}>
            Real company interviews for your students, including those who have finished the course. What you add stays
            &quot;not confirmed&quot; until the TQC placement team checks it.
          </p>
          {q && shownJobs.length === 0
            ? <p className="muted" style={{ margin: 0 }}>No job interviews match &quot;{q}&quot;.</p>
            : <InterviewLog rows={shownJobs} showStudent linkStudents={false} canEdit={admin} hideAdd />}
        </section>
      )}
    </>
  );
}
