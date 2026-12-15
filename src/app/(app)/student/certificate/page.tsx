import type { Metadata } from "next";
import Link from "next/link";
import { requireStudentView } from "@/lib/view-as";
import { createClient } from "@/lib/supabase/server";
import { nestedProgrammes } from "@/lib/batch-programmes";
import { formatDate } from "@/lib/data";

export const metadata: Metadata = { title: "My certificates" };
export const instant = false;

const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v);

/** Every course the student has completed, each with its printable certificate. */
export default async function MyCertificates() {
  const me = await requireStudentView();
  const supabase = await createClient();
  const { data } = await supabase.from("enrolment")
    .select("id, ended_on, batch:batch_id(name, starts_on, programme:programme_id(title, hours), batch_programme(position, programme:programme_id(title, hours)))")
    .eq("student_id", me.profileId).eq("status", "completed").order("ended_on", { ascending: false }).limit(50);
  const rows = (data ?? []).map((r) => {
    const b = one(r.batch) as { name: string; starts_on: string; programme: unknown; batch_programme: unknown } | null;
    const ps = nestedProgrammes(b);
    const hours = ps.reduce((n, p) => n + (p.hours ?? 0), 0);
    return { id: r.id, endedOn: r.ended_on as string | null, batch: b?.name ?? "", startsOn: b?.starts_on ?? null,
      title: ps.length ? ps.map((p) => p.title).join(" + ") : "Course", hours: hours || null };
  });

  return (
    <>
      <div>
        <h1>My certificates</h1>
        <p className="muted" style={{ marginTop: 0 }}>One for every course you have completed. Open one to print it or save it as a PDF.</p>
      </div>
      {rows.length === 0 ? (
        <section className="card stack">
          <p style={{ margin: 0 }}>No certificate yet. Your certificate appears here once your teacher marks your course as completed.</p>
          <p style={{ margin: 0 }}><Link href="/student">Back to My journey</Link></p>
        </section>
      ) : (
        <section className="card">
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Course</th><th>Batch</th><th>Dates</th><th></th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>{r.title}{r.hours ? <div className="small muted">{r.hours} hours</div> : null}</td>
                    <td className="small">{r.batch}</td>
                    <td className="small">{r.startsOn ? formatDate(r.startsOn) : ""}{r.endedOn ? ` to ${formatDate(r.endedOn)}` : ""}</td>
                    <td className="actions"><Link className="btn secondary small-btn" href={`/student/certificate/${r.id}`}>Open certificate</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
