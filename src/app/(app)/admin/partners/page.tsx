import type { Metadata } from "next";
import { SampleTag } from "../../sample-tag";
import Link from "next/link";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { showPhone } from "@/lib/phone";
import { ActionForm } from "../../action-form";
import { FormDialog } from "../../form-dialog";
import { UploadDialog } from "../../upload-dialog";
import { savePartner } from "./actions";
import { pageRows, searchText, pageOf, ilikeText, pageHref, clearHref, str } from "@/lib/list-params";
import { ListSearch } from "../../list-search";
import { ListFoot } from "../../list-more";

export const metadata: Metadata = { title: "Partners" };
export const instant = false;

const KIND: Record<string, string> = { tqc: "TQC", nonprofit: "Non-profit", college: "College" };

export default async function PartnersPage({ searchParams }: PageProps<"/admin/partners">) {
  await requireRole("ops", "super_admin");
  const sp = await searchParams;
  const showArchived = sp.archived === "1";
  const search = searchText(sp);
  const pg = pageOf(sp);
  const kind = str(sp.kind);
  const supabase = await createClient();
  let q = supabase.from("partner_org")
    .select("id, name, kind, city, active, is_sample, batch(count), partner_contact(name, phone, email, is_primary, active)")
    .eq("batch.archived", false).order("kind").order("name").range(pg.from, pg.to);
  if (!showArchived) q = q.eq("active", true);
  if (search) { const safe = ilikeText(search); q = q.or(`name.ilike.%${safe}%,city.ilike.%${safe}%`); }
  if (kind === "nonprofit" || kind === "college" || kind === "tqc") q = q.eq("kind", kind);
  const { data: found } = await q;
  const { rows: partners, hasNext: hasMore } = pageRows(found);

  return (
    <>
      <div>
        <h1>Partners</h1>
        <p className="muted">Open a partner to manage its contacts (and who can sign in), teachers and batches.</p>
      </div>
      <form className="card list-filters" method="get">
        <ListSearch value={search} label="Partner name or city" placeholder="Type part of a name or city" />
        <label className="small" style={{ flex: "1 1 140px" }}>Type <select name="kind" defaultValue={kind}>
          <option value="">All</option>
          <option value="nonprofit">Non-profit</option>
          <option value="college">College</option>
          <option value="tqc">TQC</option>
        </select></label>
        {showArchived && <input type="hidden" name="archived" value="1" />}
        <button className="btn primary" type="submit">Apply filters</button>
      </form>

      <section className="card stack">
        <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <h2 style={{ margin: 0 }}>{showArchived ? "All partners" : "Active partners"}</h2>
          <div className="list-head-actions">
            <Link className="small" href={showArchived ? "/admin/partners" : "/admin/partners?archived=1"}>
              {showArchived ? "Hide archived" : "Show archived"}
            </Link>
            <UploadDialog kind="partner" />
            <FormDialog label="+ Add partner" title="Add a partner">
          <ActionForm action={savePartner} label="Add partner" variant="primary">
            <label>Name <input name="name" required minLength={2} maxLength={120} /></label>
            <label>Type <select name="kind" defaultValue="nonprofit">
              <option value="nonprofit">Non-profit</option>
              <option value="college">College</option>
            </select></label>
            <label className="small">City (optional) <input name="city" maxLength={80} /></label>
            <label className="small">About (optional) <textarea name="about" rows={2} maxLength={1000} placeholder="Who they are and who they work with" /></label>
            <label className="small">Website (optional) <input name="website" inputMode="url" maxLength={300} placeholder="https://" /></label>
            <label className="small">Google Maps link (optional) <input name="maps_link" inputMode="url" maxLength={500} placeholder="https://maps.app.goo.gl/…" /></label>
            <fieldset className="stack" style={{ gap: 8, border: 0, padding: 0, margin: 0 }}>
              <legend className="small muted">First contact (optional; you can add more on the partner&apos;s page)</legend>
              <label className="small">Name <input name="contact_name" maxLength={120} /></label>
              <label className="small">Mobile <input name="contact_phone" type="tel" inputMode="tel" placeholder="98765 43210" /></label>
              <label className="small">Email <input name="contact_email" type="email" maxLength={254} /></label>
            </fieldset>
          </ActionForm>
            </FormDialog>
          </div>
        </div>
        {(partners ?? []).length ? (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Partner</th><th>Type</th><th>City</th><th>Primary contact</th><th>Batches</th></tr></thead>
              <tbody>
                {(partners ?? []).map((p) => {
                  const c = ((p.partner_contact ?? []) as { name: string; phone: string | null; email: string | null; is_primary: boolean; active: boolean }[])
                    .find((x) => x.is_primary && x.active);
                  return (
                    <tr key={p.id}>
                      <td><Link href={`/admin/partners/${p.id}`}>{p.name}</Link><SampleTag on={p.is_sample} /> {!p.active && <span className="chip risk">archived</span>}</td>
                      <td>{KIND[p.kind]}</td>
                      <td className="small">{p.city ?? ""}</td>
                      <td className="small">
                        {c ? <>
                          {c.name}
                          {c.phone && <div><a href={`tel:${c.phone}`}>{showPhone(c.phone)}</a></div>}
                          {c.email && <div><a href={`mailto:${c.email}`}>{c.email}</a></div>}
                        </> : <span className="chip warn">no contact</span>}
                      </td>
                      <td>{(p.batch as { count: number }[] | null)?.[0]?.count ?? 0}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : !search && !kind ? <p className="notice info" style={{ margin: 0 }}>No partners yet. Use Add partner to add the first one.</p> : null}
        {(partners.length > 0 || search || kind || pg.page > 1) && (
          <ListFoot page={pg.page} shown={partners.length} hasNext={hasMore} prevHref={pageHref("/admin/partners", sp, pg.page - 1)} nextHref={pageHref("/admin/partners", sp, pg.page + 1)}
            searching={!!search || !!kind} clearHref={clearHref("/admin/partners", sp)} />
        )}
      </section>

    </>
  );
}
