import { FormDialog } from "../form-dialog";
import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/data";
import { STUDENT_PAGE, pageRows, searchText, pageOf, ilikeText, pageHref, clearHref } from "@/lib/list-params";
import { ListSearch } from "../list-search";
import { ListFoot } from "../list-more";
import { SearchPicker } from "../search-picker";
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
  const q = searchText(sp);
  const pg = pageOf(sp, STUDENT_PAGE);
  const partner = String(sp.partner ?? "");
  const batch = String(sp.batch ?? "");
  const status = String(sp.status ?? "active");
  const supabase = await createClient();

  let query = supabase.from("enrolment")
    .select("id, status, placement_ready, student:student_id!inner(id, full_name, email), batch:batch_id!inner(id, name, partner_id, partner:partner_id(name))")
    .order("created_at", { ascending: false }).range(pg.from, pg.to);
  if (status && status !== "all") query = query.eq("status", status);
  if (batch) query = query.eq("batch_id", batch);
  if (partner) query = query.eq("batch.partner_id", partner);
  if (q) {
    const safe = ilikeText(q);
    query = query.or(`full_name.ilike.%${safe}%,email.ilike.%${safe}%`, { referencedTable: "student" });
  }
  const [rows, partners, batches, access] = await Promise.all([
    query,
    supabase.from("partner_org").select("id, name").order("name"),
    supabase.from("batch").select("id, name, partner:partner_id(name)").eq("archived", false).order("name"),
    supabase.from("access_request").select("email, name, note, created_at").order("created_at", { ascending: false }).limit(50),
  ]);

  const all = rows.data ?? [];
  const { rows: shown, hasNext } = pageRows(all, pg.size);
  const batchOptions = (batches.data ?? []).map((b) => ({ id: b.id, label: b.name, detail: one(b.partner as unknown as { name: string } | null)?.name }));

  return (
    <>
      <div>
        <div className="list-head">
          <h1 style={{ margin: 0 }}>Students</h1>
          <a className="btn secondary small-btn" download
            href={`/students/export?${new URLSearchParams({ status, partner, batch, q }).toString()}`}>Download CSV</a>
        </div>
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
                  <summary className="small">Link to someone already in QuestConnect</summary>
                  <ActionForm action={addSignInEmail} hidden={{ extra: a.email }} label="Link this email">
                    <label className="small">Their email in QuestConnect <input name="main" type="email" required placeholder="e.g. their college email" /></label>
                  </ActionForm>
                </details>
              </li>
            ))}
          </ul>
        </section>
      )}
      <form className="card list-filters" method="get">
        <ListSearch value={q} label="Name or email" placeholder="Type part of a name or email" />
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
        <button className="btn primary" type="submit">Apply filters</button>
      </form>
      <section className="card stack">
        {shown.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Student</th><th>Batch</th><th>Partner</th><th>Status</th><th></th></tr></thead>
              <tbody>
                {shown.map((r) => {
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
                              <SearchPicker name="to" label="New batch" required placeholder="Type part of the batch or partner name"
                                options={batchOptions.filter((x) => x.id !== b?.id)} />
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
        ) : null}
        <ListFoot page={pg.page} size={pg.size} shown={shown.length} hasNext={hasNext} prevHref={pageHref("/students", sp, pg.page - 1)} nextHref={pageHref("/students", sp, pg.page + 1)}
          searching={!!q || !!partner || !!batch} clearHref={clearHref("/students", sp)} />
      </section>
    </>
  );
}
