import { FormDialog } from "../../form-dialog";
import { SampleTag } from "../../sample-tag";
import { UploadDialog } from "../../upload-dialog";
import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { nestedProgrammes } from "@/lib/batch-programmes";
import { formatDate, todayIST } from "@/lib/data";
import { pageRows, searchText, pageOf, ilikeText, pageHref, clearHref, str } from "@/lib/list-params";
import { ListSearch } from "../../list-search";
import { ListFoot } from "../../list-more";
import { ActionForm } from "../../action-form";
import { saveBatch } from "../partners/actions";
import { BatchFields } from "../partners/partner-page";

export const metadata: Metadata = { title: "Batches" };
export const instant = false;

const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v);

export default async function BatchesPage({ searchParams }: PageProps<"/admin/batches">) {
  await requireRole("ops", "super_admin");
  const sp = await searchParams;
  const showArchived = sp.archived === "1";
  const search = searchText(sp);
  const pg = pageOf(sp);
  const partnerId = str(sp.partner), programmeId = str(sp.programme), when = str(sp.when);
  const supabase = await createClient();
  const today = await todayIST();
  let q = supabase.from("batch")
    .select("id, name, starts_on, ends_on, planned_ends_on, archived, is_sample, partner:partner_id(id, name), programme:programme_id(code), batch_programme(position, programme:programme_id(code)), enrolment(count)")
    .eq("enrolment.status", "active").order("starts_on", { ascending: false }).range(pg.from, pg.to);
  if (!showArchived) q = q.eq("archived", false);
  if (search) q = q.ilike("name", `%${ilikeText(search)}%`);
  if (partnerId) q = q.eq("partner_id", partnerId);
  if (programmeId) {
    // Any batch that runs this programme, main or not (0041).
    const { data: withProg } = await supabase.from("batch_programme").select("batch_id").eq("programme_id", programmeId).limit(2000);
    q = q.in("id", (withProg ?? []).map((r) => r.batch_id));
  }
  if (when === "running") q = q.lte("starts_on", today).gte("ends_on", today);
  if (when === "upcoming") q = q.gt("starts_on", today);
  if (when === "finished") q = q.lt("ends_on", today);
  const [found, partners, programmes, bt] = await Promise.all([
    q,
    supabase.from("partner_org").select("id, name").eq("active", true).order("name"),
    supabase.from("programme").select("id, code, title").order("code"),
    supabase.from("batch_teacher").select("batch_id, is_lead, teacher:teacher_id(full_name)"),
  ]);
  const { rows: batchRows, hasNext: hasMore } = pageRows(found.data);
  const batches = { data: batchRows };
  const filtering = !!(search || partnerId || programmeId || when);
  const teachersOf = new Map<string, string[]>();
  for (const r of bt.data ?? []) {
    const n = one(r.teacher as unknown as { full_name: string } | null)?.full_name;
    if (n) teachersOf.set(r.batch_id, [...(teachersOf.get(r.batch_id) ?? []), r.is_lead ? `${n} (lead)` : n]);
  }

  return (
    <>
      <div>
        <h1>Batches</h1>
        <p className="muted">Every partner&apos;s batches in one list. Open a batch&apos;s partner to edit it.</p>
      </div>
      <form className="card list-filters" method="get">
        <ListSearch value={search} label="Batch name" placeholder="Type part of a batch name" />
        <label className="small" style={{ flex: "1 1 160px" }}>Partner <select name="partner" defaultValue={partnerId}>
          <option value="">All</option>
          {(partners.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select></label>
        <label className="small" style={{ flex: "1 1 160px" }}>Programme <select name="programme" defaultValue={programmeId}>
          <option value="">All</option>
          {(programmes.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.code}</option>)}
        </select></label>
        <label className="small" style={{ flex: "1 1 130px" }}>When <select name="when" defaultValue={when}>
          <option value="">Any time</option>
          <option value="running">Running now</option>
          <option value="upcoming">Starting later</option>
          <option value="finished">Finished</option>
        </select></label>
        {showArchived && <input type="hidden" name="archived" value="1" />}
        <button className="btn primary" type="submit">Apply filters</button>
      </form>
      <section className="card stack">
        <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <h2 style={{ margin: 0 }}>{showArchived ? "All batches" : "Current batches"}</h2>
          <div className="list-head-actions"><Link className="small" href={showArchived ? "/admin/batches" : "/admin/batches?archived=1"}>{showArchived ? "Hide archived" : "Show archived"}</Link>
<UploadDialog kind="batch" />
<FormDialog label="+ Add batch" title="Add a batch">
<ActionForm action={saveBatch} label="Add batch" variant="primary">
            <BatchFields programmes={programmes.data ?? []} partners={partners.data ?? []} />
          </ActionForm>
</FormDialog></div>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Batch</th><th>Partner</th><th>Programme</th><th>Dates</th><th>Teachers</th><th>Students</th></tr></thead>
            <tbody>
              {(batches.data ?? []).map((b) => {
                const p = one(b.partner as unknown as { id: string; name: string } | null);
                return (
                  <tr key={b.id}>
                    <td><Link href={`/batch/${b.id}`}>{b.name}</Link><SampleTag on={b.is_sample} /> {b.archived && <span className="chip risk">archived</span>}</td>
                    <td>{p && <Link href={`/admin/partners/${p.id}`}>{p.name}</Link>}</td>
                    <td className="small">{nestedProgrammes(b as never).map((p) => p.code).join(" + ")}</td>
                    <td className="small">{formatDate(b.starts_on)} to {formatDate(b.ends_on)}{b.ends_on !== b.planned_ends_on && <div className="muted">planned {formatDate(b.planned_ends_on)}</div>}</td>
                    <td className="small">{teachersOf.get(b.id)?.join(", ") ?? <span className="chip warn">none</span>}</td>
                    <td><Link href={`/batch/${b.id}/people`}>{(b.enrolment as { count: number }[] | null)?.[0]?.count ?? 0}</Link></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <ListFoot page={pg.page} shown={batches.data.length} hasNext={hasMore} prevHref={pageHref("/admin/batches", sp, pg.page - 1)} nextHref={pageHref("/admin/batches", sp, pg.page + 1)}
          searching={filtering} clearHref={clearHref("/admin/batches", sp)} />
      </section>
    </>
  );
}
