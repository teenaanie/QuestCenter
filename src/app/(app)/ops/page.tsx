import Link from "next/link";
import type { Metadata } from "next";
import { requireRole } from "@/lib/session";
import { visibleBatches, visibleStudents, formatDate } from "@/lib/data";
import { createClient } from "@/lib/supabase/server";

type Impact = {
  enrolled: number; completed: number; dropped: number; active: number; ready: number; placed: number; placed_any?: number;
  salary_avg: number | null; salary_median: number | null; english_students: number; english_gain_avg: number | null;
};
const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : "–");
const rupees = (n: number | null) => (n == null ? "–" : `₹${Math.round(n).toLocaleString("en-IN")}`);

export const metadata: Metadata = { title: "Overview" };

// Everything here depends on who is signed in, so there is no shared shell to
// prefetch; the page renders per request (loading.tsx covers the wait).
export const instant = false;

export default async function OpsHome() {
  await requireRole("ops", "super_admin");
  const supabase = await createClient();
  const [batches, students, impactRes, access] = await Promise.all([
    visibleBatches(), visibleStudents(),
    supabase.rpc("impact_numbers", {}),
    supabase.from("access_request").select("email", { count: "exact", head: true }),
  ]);
  const impact = impactRes.data as Impact | null;
  const ready = students.filter((s) => s.placementReady).length;
  const partners = new Set(batches.map((b) => b.partnerName)).size;

  return (
    <>
      <h1>Overview</h1>
      {(access.count ?? 0) > 0 && (
        <p className="notice info"><Link href="/students?access=1">{access.count} {access.count === 1 ? "person has" : "people have"} asked to be added</Link>. They signed in with an email TQC hasn&apos;t added yet.</p>
      )}
      {impact && (
        <section className="card stack" aria-labelledby="impact">
          <h2 id="impact" style={{ margin: 0 }}>Impact so far</h2>
          <p className="small muted" style={{ margin: 0 }}>Every batch, all partners. Placed counts only offers the placement team has confirmed, using each student&apos;s latest job stage.</p>
          <div className="grid cols-3">
            <div><div className="stat">{impact.enrolled}</div><p className="small muted">students trained ({impact.active} still learning)</p></div>
            <div><div className="stat">{pct(impact.completed, impact.completed + impact.dropped)}</div><p className="small muted">completion ({impact.completed} completed, {impact.dropped} dropped)</p></div>
            <div><div className="stat">{pct(impact.ready, impact.enrolled)}</div><p className="small muted">marked ready for placement ({impact.ready})</p></div>
            <div><div className="stat">{pct(impact.placed, impact.completed)}</div><p className="small muted">of completed students placed ({impact.placed}{impact.placed_any != null && impact.placed_any > impact.placed ? `; ${impact.placed_any} counting students still learning` : ""})</p></div>
            <div><div className="stat">{rupees(impact.salary_avg)}</div><p className="small muted">average monthly salary (median {rupees(impact.salary_median)})</p></div>
            <div><div className="stat">{impact.english_gain_avg != null ? `${impact.english_gain_avg >= 0 ? "+" : ""}${impact.english_gain_avg} pts` : "–"}</div><p className="small muted">English improvement, first to best interview ({impact.english_students} students)</p></div>
          </div>
        </section>
      )}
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
