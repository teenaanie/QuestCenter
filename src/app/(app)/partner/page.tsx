import type { Metadata } from "next";
import { requireRole } from "@/lib/session";
import { visibleBatches, visibleStudents, formatDate } from "@/lib/data";
import { StudentsTable } from "../students-table";

export const metadata: Metadata = { title: "Our students" };

// Everything here depends on who is signed in, so there is no shared shell to
// prefetch; the page renders per request (loading.tsx covers the wait).
export const instant = false;

export default async function PartnerHome() {
  await requireRole("partner");
  const [batches, students] = await Promise.all([visibleBatches(), visibleStudents()]);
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
    </>
  );
}
