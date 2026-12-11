import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { formatDate, LIST_LIMIT } from "@/lib/data";
import { ActionForm } from "../action-form";
import { addBatch, addPartner, invitePerson, updatePerson } from "./actions";

export const metadata: Metadata = { title: "Admin" };
export const instant = false;

const ROLE_LABEL: Record<string, string> = {
  teacher: "Teacher", ops: "Operations", placement: "Placement", partner: "Partner", super_admin: "Super admin", student: "Student",
};
const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v);

export default async function AdminPage() {
  const me = await requireRole("ops", "super_admin");
  const isSuper = me.role === "super_admin";
  const supabase = await createClient();
  const [partners, programmes, batches, people, teachers] = await Promise.all([
    supabase.from("partner_org").select("id, name, kind").order("name"),
    supabase.from("programme").select("id, code, title, hours").order("code"),
    supabase.from("batch").select("id, name, starts_on, ends_on, plan_cadence, partner:partner_id(name), programme:programme_id(code), enrolment(count)")
      .eq("enrolment.status", "active").order("starts_on", { ascending: false }).limit(LIST_LIMIT),
    supabase.from("profile").select("id, full_name, email, role, partner_id, active, auth_user_id, partner:partner_id(name)")
      .neq("role", "student").order("role").order("full_name").limit(LIST_LIMIT),
    supabase.from("batch_teacher").select("batch_id, teacher:teacher_id(full_name)"),
  ]);
  const teacherNames = new Map<string, string[]>();
  for (const t of teachers.data ?? []) {
    const n = one(t.teacher as { full_name: string } | { full_name: string }[] | null)?.full_name;
    if (n) teacherNames.set(t.batch_id, [...(teacherNames.get(t.batch_id) ?? []), n]);
  }
  const roleChoices = isSuper ? ["teacher", "placement", "partner", "ops", "super_admin"] : ["teacher", "placement", "partner"];

  return (
    <>
      <div>
        <h1>Admin</h1>
        <p><Link className="btn secondary" href="/admin/settings">Settings</Link></p>
        <p className="muted">Add partners, batches and staff. Students are added from each batch&apos;s Students page.
          Everything here is recorded in the audit log.</p>
      </div>

      <section className="card stack">
        <h2>Batches</h2>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Batch</th><th>Partner</th><th>Programme</th><th>Dates</th><th>Teachers</th><th>Students</th><th></th></tr></thead>
            <tbody>
              {(batches.data ?? []).map((b) => (
                <tr key={b.id}>
                  <td>{b.name}</td>
                  <td>{one(b.partner as unknown as { name: string } | null)?.name}</td>
                  <td className="small">{one(b.programme as unknown as { code: string } | null)?.code}</td>
                  <td className="small">{formatDate(b.starts_on)} to {formatDate(b.ends_on)}</td>
                  <td className="small">{teacherNames.get(b.id)?.join(", ") ?? <span className="chip warn">none</span>}</td>
                  <td>{(b.enrolment as { count: number }[] | null)?.[0]?.count ?? 0}</td>
                  <td><Link href={`/batch/${b.id}/people`}>Students and teachers</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <details>
          <summary>Add a batch</summary>
          <div style={{ paddingTop: 10, maxWidth: 520 }}>
            <ActionForm action={addBatch} label="Add batch" variant="primary">
              <label>Name <input name="name" required maxLength={120} placeholder="e.g. Panaah DA – Jan 2027" /></label>
              <label>Partner <select name="partner" required defaultValue="">
                <option value="" disabled>Choose…</option>
                {(partners.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select></label>
              <label>Programme <select name="programme" required defaultValue="">
                <option value="" disabled>Choose…</option>
                {(programmes.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.code}: {p.title}</option>)}
              </select></label>
              <label>Starts <input type="date" name="starts_on" required /></label>
              <label>Ends <input type="date" name="ends_on" required /></label>
              <label>Plan <select name="cadence" defaultValue="weekly">
                <option value="weekly">Weekly (short programmes, e.g. 3 months)</option>
                <option value="monthly">Monthly (long programmes, e.g. college)</option>
              </select></label>
              <label>Google Classroom ID (optional) <input name="classroom" inputMode="numeric" placeholder="The number in the class link" /></label>
            </ActionForm>
          </div>
        </details>
      </section>

      <section className="card stack">
        <h2>Partners</h2>
        <ul style={{ margin: 0, paddingLeft: 18 }}>
          {(partners.data ?? []).map((p) => <li key={p.id}>{p.name} <span className="small muted">· {p.kind === "college" ? "College" : p.kind === "tqc" ? "TQC" : "Non-profit"}</span></li>)}
        </ul>
        <details>
          <summary>Add a partner</summary>
          <div style={{ paddingTop: 10, maxWidth: 420 }}>
            <ActionForm action={addPartner} label="Add partner" variant="primary">
              <label>Name <input name="name" required minLength={2} maxLength={120} /></label>
              <label>Type <select name="kind" defaultValue="nonprofit">
                <option value="nonprofit">Non-profit</option>
                <option value="college">College</option>
              </select></label>
            </ActionForm>
          </div>
        </details>
        <p className="small muted" style={{ margin: 0 }}>Programmes: {(programmes.data ?? []).map((p) => `${p.code} (${p.title}, ${p.hours} h)`).join(" · ")}</p>
      </section>

      <section className="card stack">
        <h2>Staff and partner users</h2>
        <p className="small muted" style={{ margin: 0 }}>
          Adding someone here lets them sign in with that email. &ldquo;Not signed in yet&rdquo; means they haven&apos;t used it.
          {!isSuper && " Only a super admin can add operations staff or change someone's role."}
        </p>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {(people.data ?? []).map((p) => {
                const staffRow = p.role === "ops" || p.role === "super_admin";
                const canEdit = isSuper || !staffRow;
                return (
                  <tr key={p.id}>
                    <td>{p.full_name}</td>
                    <td className="small">{p.email}</td>
                    <td>{ROLE_LABEL[p.role]}{p.role === "partner" && <span className="small muted"> · {one(p.partner as unknown as { name: string } | null)?.name}</span>}</td>
                    <td className="small">{!p.active ? <span className="chip risk">switched off</span> : p.auth_user_id ? "Signed in" : <span className="muted">Not signed in yet</span>}</td>
                    <td>
                      {canEdit && p.id !== me.profileId && (
                        <details>
                          <summary className="small">Change</summary>
                          <div style={{ paddingTop: 8, minWidth: 240 }}>
                            <ActionForm action={updatePerson} hidden={{ profile: p.id }} label="Save">
                              <label className="small">Name <input name="name" defaultValue={p.full_name} required maxLength={120} /></label>
                              {isSuper ? (
                                <label className="small">Role <select name="role" defaultValue={p.role}>
                                  {["teacher", "placement", "partner", "ops", "super_admin"].map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                                </select></label>
                              ) : <input type="hidden" name="role" value={p.role} />}
                              {isSuper ? (
                                <label className="small">Organisation (partner users) <select name="partner" defaultValue={p.partner_id ?? ""}>
                                  <option value="">None</option>
                                  {(partners.data ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                                </select></label>
                              ) : <input type="hidden" name="partner" value={p.partner_id ?? ""} />}
                              <label className="small"><input type="checkbox" name="active" defaultChecked={p.active} /> Can sign in</label>
                            </ActionForm>
                          </div>
                        </details>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <details>
          <summary>Add a person</summary>
          <div style={{ paddingTop: 10, maxWidth: 420 }}>
            <ActionForm action={invitePerson} label="Add person" variant="primary">
              <label>Name <input name="name" required maxLength={120} /></label>
              <label>Email (the one they&apos;ll sign in with) <input type="email" name="email" required maxLength={254} /></label>
              <label>Role <select name="role" defaultValue="teacher">
                {roleChoices.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
              </select></label>
              <label>Organisation (only for partner users) <select name="partner" defaultValue="">
                <option value="">None</option>
                {(partners.data ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select></label>
            </ActionForm>
          </div>
        </details>
      </section>
    </>
  );
}
