import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole, HOME } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { visibleStudents } from "@/lib/data";
import { getBatch } from "@/lib/plans";
import { ActionForm } from "../../../action-form";
import { addStudent, endEnrolment, importStudents, setTeacher } from "../../../admin/actions";

export const metadata: Metadata = { title: "Students and teachers" };
export const instant = false;

export default async function BatchPeoplePage({ params }: PageProps<"/batch/[id]/people">) {
  const me = await requireRole("teacher", "ops", "super_admin");
  const { id } = await params;
  const batch = await getBatch(id);
  if (!batch) notFound();
  const isStaff = me.role !== "teacher";
  const supabase = await createClient();
  const [students, assigned, allTeachers, logins] = await Promise.all([
    visibleStudents({ batchId: batch.id }),
    supabase.from("batch_teacher").select("teacher:teacher_id(id, full_name, email)").eq("batch_id", batch.id),
    isStaff ? supabase.from("profile").select("id, full_name").eq("role", "teacher").eq("active", true).order("full_name") : Promise.resolve({ data: [] }),
    supabase.from("profile").select("id, auth_user_id").eq("role", "student").not("auth_user_id", "is", null).limit(1000),
  ]);
  const signedIn = new Set((logins.data ?? []).map((p) => p.id));
  const teachers = (assigned.data ?? []).map((r) => (Array.isArray(r.teacher) ? r.teacher[0] : r.teacher) as { id: string; full_name: string; email: string } | null).filter(Boolean) as { id: string; full_name: string; email: string }[];
  const assignedIds = new Set(teachers.map((t) => t.id));

  return (
    <>
      <div>
        <p className="small muted"><Link href={isStaff ? "/admin" : HOME[me.role]}>← Back</Link></p>
        <h1>Students and teachers</h1>
        <p className="muted">{batch.name} · {batch.programmeTitle}. A student added here can sign in with Google or an email link using that email.</p>
      </div>

      <section className="card stack">
        <h2>Teachers</h2>
        {teachers.length ? (
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {teachers.map((t) => (
              <li key={t.id}>
                {t.full_name} <span className="small muted">{t.email}</span>
                {isStaff && (
                  <div style={{ display: "inline-block", marginLeft: 8 }}>
                    <ActionForm action={setTeacher} hidden={{ batch: batch.id, teacher: t.id, on: "0" }} label="Remove" confirm={`Remove ${t.full_name} from this batch?`} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        ) : <p className="notice info" style={{ margin: 0 }}>No teacher yet.</p>}
        {isStaff && (
          <ActionForm action={setTeacher} hidden={{ batch: batch.id, on: "1" }} label="Assign teacher">
            <label className="small">Teacher <select name="teacher" required defaultValue="">
              <option value="" disabled>Choose…</option>
              {(allTeachers.data ?? []).filter((t) => !assignedIds.has(t.id)).map((t) => <option key={t.id} value={t.id}>{t.full_name}</option>)}
            </select></label>
            <span className="small muted">New teachers are added on the <Link href="/admin">Admin</Link> page first.</span>
          </ActionForm>
        )}
      </section>

      <section className="card stack">
        <h2>Students ({students.length})</h2>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Name</th><th>Email</th><th>Background</th><th>Signed in</th><th></th></tr></thead>
            <tbody>
              {students.map((s) => (
                <tr key={s.enrolmentId}>
                  <td>{s.name}</td>
                  <td className="small">{s.email}</td>
                  <td className="small">{[s.background.degree, s.background.year, s.background.english_level && `English ${s.background.english_level}`].filter(Boolean).join(" · ") || <span className="muted">–</span>}</td>
                  <td className="small">{signedIn.has(s.studentId) ? "Yes" : <span className="muted">Not yet</span>}</td>
                  <td>
                    <details>
                      <summary className="small">More</summary>
                      <div className="stack" style={{ gap: 6, paddingTop: 6 }}>
                        <ActionForm action={endEnrolment} hidden={{ enrolment: s.enrolmentId, batch: batch.id, status: "completed" }} label="Mark course completed" />
                        <ActionForm action={endEnrolment} hidden={{ enrolment: s.enrolmentId, batch: batch.id, status: "dropped" }} label="Remove from batch"
                          confirm={`Remove ${s.name} from ${batch.name}? Their records are kept.`} />
                      </div>
                    </details>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {students.length === 0 && <p className="muted" style={{ margin: 0 }}>No students yet.</p>}
      </section>

      <section className="card stack">
        <h2>Add one student</h2>
        <div style={{ maxWidth: 460 }}>
          <ActionForm action={addStudent} hidden={{ batch: batch.id }} label="Add student" variant="primary">
            <label>Name <input name="name" required maxLength={120} /></label>
            <label>Email (the one they&apos;ll sign in with) <input type="email" name="email" required maxLength={254} /></label>
            <label>Degree (optional) <input name="degree" maxLength={60} placeholder="e.g. BCom" /></label>
            <label>Year (optional) <input name="year" maxLength={20} placeholder="e.g. Final year" /></label>
            <label>English level (optional) <select name="english_level" defaultValue="">
              <option value="">Not assessed yet</option>
              {["A1", "A2", "B1", "B2", "C1"].map((l) => <option key={l} value={l}>{l}</option>)}
            </select></label>
          </ActionForm>
        </div>
      </section>

      <section className="card stack">
        <h2>Add many students</h2>
        <p className="small muted" style={{ margin: 0 }}>
          Paste one student per line: <code>name, email, degree, year, English level</code>. Only name and email are needed.
          You can copy the columns straight from a Google Sheet. Up to 200 at a time; anyone already in the batch is skipped.
        </p>
        <ActionForm action={importStudents} hidden={{ batch: batch.id }} label="Add these students" pendingLabel="Adding…">
          <textarea name="rows" rows={6} required placeholder={"Asha Patil, asha.patil@example.org, BCom, Final year, A2\nRahul Jadhav, rahul.j@example.org"} />
        </ActionForm>
      </section>
    </>
  );
}
