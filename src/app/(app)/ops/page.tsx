import Link from "next/link";
import type { Metadata } from "next";
import { requireRole } from "@/lib/session";
import { visibleBatches, visibleStudents, formatDate } from "@/lib/data";

export const metadata: Metadata = { title: "Overview" };

// Everything here depends on who is signed in, so there is no shared shell to
// prefetch; the page renders per request (loading.tsx covers the wait).
export const instant = false;

export default async function OpsHome() {
  await requireRole("ops", "super_admin");
  const [batches, students] = await Promise.all([visibleBatches(), visibleStudents()]);
  const ready = students.filter((s) => s.placementReady).length;
  const partners = new Set(batches.map((b) => b.partnerName)).size;

  return (
    <>
      <h1>Overview</h1>
      <section className="grid cols-3">
        <div className="card"><div className="stat">{students.length}</div><p className="small muted">active students</p></div>
        <div className="card"><div className="stat">{batches.length}</div><p className="small muted">batches across {partners} partners</p></div>
        <div className="card"><div className="stat">{ready}</div><p className="small muted">ready for placement</p></div>
      </section>
      <section className="card stack">
        <h2>Batches</h2>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Batch</th>
                <th scope="col">Partner</th>
                <th scope="col">Programme</th>
                <th scope="col">Dates</th>
                <th scope="col">Students</th>
                <th scope="col">Ready</th>
              </tr>
            </thead>
            <tbody>
              {batches.map((b) => {
                const rows = students.filter((s) => s.batchId === b.id);
                return (
                  <tr key={b.id}>
                    <td>
                      <Link href={`/batch/${b.id}/plan`}>{b.name}</Link>
                      <div className="small">
                        <Link href={`/batch/${b.id}/people`}>Students</Link> · <Link href={`/batch/${b.id}/attendance`}>Attendance</Link> · <Link href={`/batch/${b.id}/assignments`}>Assignments</Link> · <Link href={`/batch/${b.id}/interviews`}>Interviews</Link> · <Link href={`/batch/${b.id}/feedback`}>Feedback</Link>
                      </div>
                    </td>
                    <td>{b.partnerName}</td>
                    <td className="small">{b.programmeCode}</td>
                    <td className="small">{formatDate(b.startsOn)} to {formatDate(b.endsOn)}</td>
                    <td>{rows.length}</td>
                    <td>{rows.filter((r) => r.placementReady).length}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
