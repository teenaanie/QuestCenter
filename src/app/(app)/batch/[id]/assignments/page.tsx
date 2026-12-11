import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole, HOME } from "@/lib/session";
import { visibleStudents, nowMs } from "@/lib/data";
import { getBatch } from "@/lib/plans";
import { courseworkForBatch, submissionLabel } from "@/lib/tracking";

export const metadata: Metadata = { title: "Assignments" };
export const instant = false;

function due(iso: string | null) {
  if (!iso) return "No due date";
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
}

export default async function AssignmentsPage({ params }: PageProps<"/batch/[id]/assignments">) {
  const me = await requireRole("teacher", "ops", "super_admin", "placement");
  const { id } = await params;
  const batch = await getBatch(id);
  if (!batch) notFound();
  const [students, { items, subs }, now] = await Promise.all([visibleStudents({ batchId: batch.id }), courseworkForBatch(batch.id), nowMs()]);
  const sample = items.some((i) => i.source === "sample");

  return (
    <>
      <div>
        <p className="small muted"><Link href={HOME[me.role]}>← Back</Link></p>
        <h1>Assignments</h1>
        <p className="muted">{batch.name}. Copied from Google Classroom; Mera Safar never changes anything in Classroom.</p>
        {sample && <p className="notice info">These are sample assignments. Real ones appear here once the batch&apos;s Google Classroom is connected.</p>}
      </div>
      {items.length === 0 ? <p className="card muted">No assignments yet.</p> : (
        <section className="card">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Student</th>
                  {items.map((c) => <th key={c.id} title={c.title} style={{ minWidth: 110 }}>{c.title.split(":")[0]}<div className="small">due {due(c.dueAt)}</div></th>)}
                  <th>Missing</th>
                </tr>
              </thead>
              <tbody>
                {students.map((s) => {
                  let missing = 0;
                  return (
                    <tr key={s.studentId}>
                      <td>{s.name}</td>
                      {items.map((c) => {
                        const sub = subs.get(`${c.id}:${s.studentId}`) ?? null;
                        const l = submissionLabel(sub, c.dueAt, now);
                        if (l.tone === "risk") missing++;
                        return (
                          <td key={c.id} className="small">
                            {sub?.grade != null ? <strong>{sub.grade}/{c.maxPoints}</strong> : <span className={`chip ${l.tone}`}>{l.text}</span>}
                            {sub?.grade != null && sub.late && <span className="muted"> late</span>}
                          </td>
                        );
                      })}
                      <td>{missing > 0 ? <span className="chip risk">{missing}</span> : <span className="muted">0</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
