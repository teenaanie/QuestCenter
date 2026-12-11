import { FormDialog } from "../../form-dialog";
import { UploadDialog } from "../../upload-dialog";
import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { formatDate, LIST_LIMIT } from "@/lib/data";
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
  const supabase = await createClient();
  let q = supabase.from("batch")
    .select("id, name, starts_on, ends_on, planned_ends_on, archived, partner:partner_id(id, name), programme:programme_id(code), enrolment(count)")
    .eq("enrolment.status", "active").order("starts_on", { ascending: false }).limit(LIST_LIMIT);
  if (!showArchived) q = q.eq("archived", false);
  const [batches, partners, programmes, bt] = await Promise.all([
    q,
    supabase.from("partner_org").select("id, name").eq("active", true).order("name"),
    supabase.from("programme").select("id, code, title").order("code"),
    supabase.from("batch_teacher").select("batch_id, is_lead, teacher:teacher_id(full_name)"),
  ]);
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
                    <td><Link href={`/batch/${b.id}`}>{b.name}</Link> {b.archived && <span className="chip risk">archived</span>}</td>
                    <td>{p && <Link href={`/admin/partners/${p.id}`}>{p.name}</Link>}</td>
                    <td className="small">{one(b.programme as unknown as { code: string } | null)?.code}</td>
                    <td className="small">{formatDate(b.starts_on)} to {formatDate(b.ends_on)}{b.ends_on !== b.planned_ends_on && <div className="muted">planned {formatDate(b.planned_ends_on)}</div>}</td>
                    <td className="small">{teachersOf.get(b.id)?.join(", ") ?? <span className="chip warn">none</span>}</td>
                    <td><Link href={`/batch/${b.id}/people`}>{(b.enrolment as { count: number }[] | null)?.[0]?.count ?? 0}</Link></td>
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
