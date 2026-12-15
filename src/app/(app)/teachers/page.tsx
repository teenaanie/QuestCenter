import { FormDialog, ListHead } from "../form-dialog";
import { UploadDialog } from "../upload-dialog";
import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { showPhone } from "@/lib/phone";
import { isStaff, myPartnerLevel } from "@/lib/access";
import { ActionForm } from "../action-form";
import { saveStaff } from "../admin/partners/actions";
import { pageRows, searchText, pageOf, ilikeText, pageHref, clearHref, str } from "@/lib/list-params";
import { ListSearch } from "../list-search";
import { ListFoot } from "../list-more";

export const metadata: Metadata = { title: "Teachers" };
export const instant = false;

const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v);

/** All teachers, TQC and partner. Ops and founders see everyone; a partner user sees their own and the TQC teachers linked to them. */
export default async function TeachersPage({ searchParams }: PageProps<"/teachers">) {
  const me = await requireRole("ops", "super_admin", "partner");
  const sp = await searchParams;
  const q = searchText(sp);
  const pg = pageOf(sp);
  const kind = str(sp.kind);
  const home = str(sp.home);
  const staff = isStaff(me);
  const partnerAdmin = me.role === "partner" && !!me.partnerId && (await myPartnerLevel(me.profileId)) === "admin";
  const supabase = await createClient();
  const tqc = await supabase.from("partner_org").select("id").eq("kind", "tqc").maybeSingle();
  let tq = supabase.from("profile").select("id, full_name, email, active, partner_id, updated_at, home:partner_id(name, kind)")
    .eq("role", "teacher").order("full_name").range(pg.from, pg.to);
  if (q) { const safe = ilikeText(q); tq = tq.or(`full_name.ilike.%${safe}%,email.ilike.%${safe}%`); }
  if (kind === "tqc" && tqc.data) tq = tq.eq("partner_id", tqc.data.id);
  if (kind === "partner" && tqc.data) tq = tq.neq("partner_id", tqc.data.id);
  if (home && staff) tq = tq.eq("partner_id", home);
  const [found, bt, partnerList] = await Promise.all([
    tq,
    supabase.from("batch_teacher").select("teacher_id, is_lead, batch:batch_id(id, name, archived)"),
    staff ? supabase.from("partner_org").select("id, name").eq("active", true).neq("kind", "tqc").order("name") : Promise.resolve({ data: [] as { id: string; name: string }[] }),
  ]);
  const { rows: teacherRows, hasNext: hasMore } = pageRows(found.data);
  const teachers = { data: teacherRows };
  const ids = teachers.data.map((t) => t.id);
  const { data: det } = ids.length ? await supabase.rpc("staff_details", { p_ids: ids }) : { data: [] };
  type Detail = { profile_id: string; phone: string | null; qualification: string | null; notes: string | null;
    address_line: string | null; city: string | null; state: string | null; pin: string | null };
  const details = new Map(((det ?? []) as Detail[]).map((d) => [d.profile_id, d]));
  const batchesOf = new Map<string, { id: string; name: string; lead: boolean }[]>();
  for (const r of bt.data ?? []) {
    const b = one(r.batch as unknown as { id: string; name: string; archived: boolean } | null);
    if (b && !b.archived) batchesOf.set(r.teacher_id, [...(batchesOf.get(r.teacher_id) ?? []), { id: b.id, name: b.name, lead: r.is_lead }]);
  }

  return (
    <>
      <div>
        <h1>Teachers</h1>
        <p className="muted">
          TQC teachers can teach for several partners; partner teachers belong to one partner.
          {staff ? " Add a partner teacher from that partner's page." : ""}
        </p>
      </div>
      <form className="card list-filters" method="get">
        <ListSearch value={q} label="Name or email" placeholder="Type part of a name or email" />
        <label className="small" style={{ flex: "1 1 140px" }}>Kind <select name="kind" defaultValue={kind}>
          <option value="">All</option>
          <option value="tqc">TQC teachers</option>
          <option value="partner">Partner teachers</option>
        </select></label>
        {staff && (
          <label className="small" style={{ flex: "1 1 160px" }}>Partner <select name="home" defaultValue={home}>
            <option value="">All</option>
            {(partnerList.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select></label>
        )}
        <button className="btn primary" type="submit">Apply filters</button>
      </form>
      <section className="card stack">
        <ListHead title="Teachers">
          {staff && tqc.data && <UploadDialog kind="teacher" context={tqc.data.id} title="Upload a list of TQC teachers" />}
          {partnerAdmin && <UploadDialog kind="teacher" context={me.partnerId ?? ""} />}
          {staff && tqc.data && (
            <FormDialog label="+ Add TQC teacher" title="Add a TQC teacher">
<ActionForm action={saveStaff} hidden={{ role: "teacher", home: tqc.data.id }} label="Add teacher" variant="primary">
              <label className="small">Name <input name="name" required maxLength={120} /></label>
              <label className="small">Email (the one they&apos;ll sign in with) <input name="email" type="email" required maxLength={254} /></label>
              <label className="small">Mobile (optional) <input name="phone" type="tel" inputMode="tel" placeholder="98765 43210" /></label>
              <label className="small">Qualification (optional) <input name="qualification" maxLength={200} /></label>
              <label className="small">Notes, seen only by TQC (optional) <textarea name="notes" rows={2} maxLength={1000} /></label>
              <label className="small">City (optional) <input name="city" maxLength={80} /></label>
            </ActionForm>
              <p className="small muted" style={{ margin: 0 }}>Then link them to partners from each partner&apos;s page.</p>
            </FormDialog>
          )}
          {partnerAdmin && (
            <FormDialog label="+ Add teacher" title="Add a teacher for your organisation">
<ActionForm action={saveStaff} hidden={{ role: "teacher", home: me.partnerId ?? "" }} label="Add teacher" variant="primary">
              <label className="small">Name <input name="name" required maxLength={120} /></label>
              <label className="small">Email (the one they&apos;ll sign in with) <input name="email" type="email" required maxLength={254} /></label>
              <label className="small">Mobile (optional) <input name="phone" type="tel" inputMode="tel" placeholder="98765 43210" /></label>
              <label className="small">Qualification (optional) <input name="qualification" maxLength={200} /></label>
              <label className="small">Notes, seen by your organisation and TQC (optional) <textarea name="notes" rows={2} maxLength={1000} /></label>
              <label className="small">City (optional) <input name="city" maxLength={80} /></label>
            </ActionForm>
            </FormDialog>
          )}
        </ListHead>
        {(teachers.data ?? []).length ? (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Teacher</th><th>Kind</th><th>Home</th><th>Batches</th><th>Phone</th><th>Qualification</th><th></th></tr></thead>
              <tbody>
                {(teachers.data ?? []).map((t) => {
                  const home = one(t.home as unknown as { name: string; kind: string } | null);
                  const isTqc = !t.partner_id || home?.kind === "tqc";
                  const d = details.get(t.id);
                  return (
                    <tr key={t.id}>
                      <td>{t.full_name} {!t.active && <span className="chip risk">switched off</span>}<div className="small muted">{t.email}</div></td>
                      <td>{isTqc ? <span className="chip ok">TQC</span> : <span className="chip warn">Partner</span>}</td>
                      <td className="small">{staff && t.partner_id ? <Link href={`/admin/partners/${t.partner_id}`}>{home?.name}</Link> : home?.name ?? "TQC"}</td>
                      <td className="small">{batchesOf.get(t.id)?.map((b, i) => (
                        <span key={b.id}>{i > 0 && ", "}<Link href={`/batch/${b.id}`}>{b.name}</Link>{b.lead && " (lead)"}</span>
                      )) ?? <span className="muted">none</span>}</td>
                      <td className="small">{d?.phone ? <a href={`tel:${d.phone}`}>{showPhone(d.phone)}</a> : "—"}</td>
                      <td className="small">{d?.qualification ?? "—"}</td>
                      <td>
                        {(staff || (partnerAdmin && !isTqc && t.partner_id === me.partnerId)) && (
                          <FormDialog label="Edit" title={`Edit ${t.full_name}`} variant="secondary" small>
                            <ActionForm action={saveStaff} hidden={{ profile: t.id, role: "teacher", home: t.partner_id ?? tqc.data?.id ?? "", seen_at: t.updated_at }} label="Save teacher">
                              <label className="small">Name <input name="name" required maxLength={120} defaultValue={t.full_name} /></label>
                              <label className="small">Email (the one they&apos;ll sign in with) <input name="email" type="email" required maxLength={254} defaultValue={t.email} /></label>
                              <label className="small">Mobile (optional) <input name="phone" type="tel" inputMode="tel" placeholder="98765 43210" defaultValue={showPhone(d?.phone)} /></label>
                              <label className="small">Qualification (optional) <input name="qualification" maxLength={200} defaultValue={d?.qualification ?? ""} /></label>
                              {(staff || !isTqc) && <label className="small">Notes (optional) <textarea name="notes" rows={2} maxLength={1000} defaultValue={d?.notes ?? ""} /></label>}
                              <label className="small">Address (optional) <input name="address_line" maxLength={200} defaultValue={d?.address_line ?? ""} /></label>
                              <label className="small">City (optional) <input name="city" maxLength={80} defaultValue={d?.city ?? ""} /></label>
                              <label className="small">State (optional) <input name="state" maxLength={80} defaultValue={d?.state ?? ""} /></label>
                              <label className="small">PIN code (optional) <input name="pin" inputMode="numeric" maxLength={6} defaultValue={d?.pin ?? ""} /></label>
                              <label className="small"><input type="checkbox" name="active" defaultChecked={t.active} /> Can sign in</label>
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
        <ListFoot page={pg.page} shown={teachers.data.length} hasNext={hasMore} prevHref={pageHref("/teachers", sp, pg.page - 1)} nextHref={pageHref("/teachers", sp, pg.page + 1)}
          searching={!!q || !!kind || !!home} clearHref={clearHref("/teachers", sp)} />
      </section>
    </>
  );
}
