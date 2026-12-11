import { FormDialog } from "../form-dialog";
import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { LIST_LIMIT, formatDate } from "@/lib/data";
import { ActionForm } from "../action-form";
import { addSignInEmail, transferStudent } from "./actions";

export const metadata: Metadata = { title: "Students" };
export const instant = false;

const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v);
const STATUS: Record<string, string> = { active: "In a batch", pending: "Asked to join", completed: "Completed", dropped: "Dropped", transferred: "Transferred" };

/** Find any student. Add students from their batch's Students page. */
export default async function StudentsPage({ searchParams }: PageProps<"/students">) {
  await requireRole("ops", "super_admin");
  const sp = await searchParams;
  const q = String(sp.q ?? "").trim().slice(0, 80);
  const partner = String(sp.partner ?? "");
  const batch = String(sp.batch ?? "");
  const status = String(sp.status ?? "active");
  const supabase = await createClient();

  let query = supabase.from("enrolment")
    .select("id, status, placement_ready, student:student_id!inner(id, full_name, email), batch:batch_id!inner(id, name, partner_id, partner:partner_id(name))")
    .order("created_at", { ascending: false }).limit(LIST_LIMIT);
  if (status && status !== "all") query = query.eq("status", status);
  if (batch) query = query.eq("batch_id", batch);
  if (partner) query = query.eq("batch.partner_id", partner);
  if (q) {
    // Commas and brackets would break the filter syntax; drop them.
    const safe = q.replace(/[,()*%]/g, " ");
    query = query.or(`full_name.ilike.%${safe}%,email.ilike.%${safe}%`, { referencedTable: "student" });
  }
  const [rows, partners, batches, access] = await Promise.all([
    query,
    supabase.from("partner_org").select("id, name").order("name"),
    supabase.from("batch").select("id, name").eq("archived", false).order("name"),
    supabase.from("access_request").select("email, name, note, created_at").order("created_at", { ascending: false }).limit(50),
  ]);

  return (
    <>
      <div>
        <h1>Students</h1>
        <p className="muted">Search every student. To add students, open their batch&apos;s Students page.</p>
      </div>
      {(access.data ?? []).length > 0 && (
        <section className="card stack accent">
          <h2 style={{ margin: 0 }}>Asked to be added ({access.data!.length})</h2>
          <p className="small muted" style={{ margin: 0 }}>These people signed in with an email TQC hasn&apos;t added. If they&apos;re already a student or teacher, link this email to them. Otherwise add them to their batch.</p>
          <ul style={{ margin: 0, paddingLeft: 18 }} className="stack">
            {access.data!.map((a) => (
              <li key={a.email}>
                <strong>{a.name}</strong> · {a.email} <span className="small muted">({formatDate(a.created_at.slice(0, 10))})</span>
                {a.note && <div className="small">“{a.note}”</div>}
                <details>
                  <summary className="small">Link to someone already in Mera Safar</summary>
                  <ActionForm action={addSignInEmail} hidden={{ extra: a.email }} label="Link this email">
                    <label className="small">Their email in Mera Safar <input name="main" type="email" required placeholder="e.g. their college email" /></label>
                  </ActionForm>
                </details>
              </li>
            ))}
          </ul>
        </section>
      )}
      <form className="card" method="get" style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end" }}>
        <label className="small" style={{ flex: "2 1 200px" }}>Name or email <input name="q" defaultValue={q} maxLength={80} /></label>
        <label className="small" style={{ flex: "1 1 160px" }}>Partner <select name="partner" defaultValue={partner}>
          <option value="">All</option>
          {(partners.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select></label>
        <label className="small" style={{ flex: "1 1 160px" }}>Batch <select name="batch" defaultValue={batch}>
          <option value="">All</option>
          {(batches.data ?? []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select></label>
        <label className="small" style={{ flex: "1 1 120px" }}>Status <select name="status" defaultValue={status}>
          <option value="active">In a batch</option>
          <option value="completed">Completed</option>
          <option value="dropped">Dropped</option>
          <option value="transferred">Transferred</option>
          <option value="pending">Asked to join</option>
          <option value="all">All</option>
        </select></label>
        <button className="btn primary" type="submit">Search</button>
      </form>
      <section className="card stack">
        <p className="small muted" style={{ margin: 0 }}>{(rows.data ?? []).length}{(rows.data ?? []).length === LIST_LIMIT && "+"} found</p>
        {(rows.data ?? []).length ? (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Student</th><th>Batch</th><th>Partner</th><th>Status</th><th></th></tr></thead>
              <tbody>
                {(rows.data ?? []).map((r) => {
                  const s = one(r.student as unknown as { id: string; full_name: string; email: string } | null);
                  const b = one(r.batch as unknown as { id: string; name: string; partner_id: string; partner: { name: string } | { name: string }[] | null } | null);
                  return (
                    <tr key={r.id}>
                      <td>{s && <Link href={`/placement/student/${s.id}`}>{s.full_name}</Link>} {r.placement_ready && <span className="chip ok">ready</span>}<div className="small muted">{s?.email}</div></td>
                      <td>{b && <Link href={`/batch/${b.id}/people`}>{b.name}</Link>}</td>
                      <td className="small">{b && <Link href={`/admin/partners/${b.partner_id}`}>{one(b.partner)?.name}</Link>}</td>
                      <td className="small">{STATUS[r.status] ?? r.status}</td>
                      <td>
                        {r.status === "active" && (
                          <FormDialog label="Move" title={`Move ${s?.full_name ?? "student"} to another batch`} variant="secondary" small>
                            <ActionForm action={transferStudent} hidden={{ enrolment: r.id }} label="Move">
                              <label className="small">New batch <select name="to" required defaultValue="">
                                <option value="" disabled>Choose…</option>
                                {(batches.data ?? []).filter((x) => x.id !== b?.id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                              </select></label>
                              <label className="small">Reason <input name="reason" required minLength={3} maxLength={300} placeholder="e.g. Moved to Pune" /></label>
                            </ActionForm>
                          </FormDialog>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <p className="notice info" style={{ margin: 0 }}>No students match. Try fewer filters.</p>}
      </section>
    </>
  );
}
