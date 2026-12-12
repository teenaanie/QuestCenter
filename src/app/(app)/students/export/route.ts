import { createClient } from "@/lib/supabase/server";
import { csvAllowed, csvResponse, one } from "@/lib/csv-route";

const STATUSES = ["active", "completed", "dropped", "transferred", "pending"];

/** Every student TQC can see, as CSV. Takes the Students page's filters: status, partner, batch, q. */
export async function GET(req: Request) {
  const { refuse } = await csvAllowed("ops", "super_admin");
  if (refuse) return refuse;
  const sp = new URL(req.url).searchParams;
  const status = sp.get("status") ?? "active";
  const uuid = (v: string | null) => (v && /^[0-9a-f-]{36}$/.test(v) ? v : null);
  const supabase = await createClient();
  let q = supabase.from("enrolment")
    .select("status, placement_ready, background, ended_on, ended_reason, student:student_id(full_name, email), batch:batch_id!inner(name, partner_id, partner:partner_id(name))")
    .limit(5000);
  if (STATUSES.includes(status)) q = q.eq("status", status);
  const batch = uuid(sp.get("batch")), partner = uuid(sp.get("partner"));
  if (batch) q = q.eq("batch_id", batch);
  if (partner) q = q.eq("batch.partner_id", partner);
  const { data, error } = await q;
  if (error) return new Response("Couldn't read students", { status: 500 });
  const text = (sp.get("q") ?? "").trim().toLowerCase();
  const rows: (string | number | null)[][] = [["Name", "Email", "Partner", "Batch", "Status", "Degree", "Year", "English level", "Ready for placement", "Ended on", "Reason"]];
  const list = (data ?? []).map((e) => {
    const s = one(e.student as unknown as { full_name: string; email: string } | null);
    const b = one(e.batch as unknown as { name: string; partner: { name: string } | { name: string }[] | null } | null);
    const bg = (e.background ?? {}) as { degree?: string; year?: string; english_level?: string };
    return [s?.full_name ?? "", s?.email ?? "", one(b?.partner)?.name ?? "", b?.name ?? "", e.status, bg.degree ?? "", bg.year ?? "", bg.english_level ?? "",
      e.placement_ready ? "yes" : "", e.ended_on ?? "", e.ended_reason ?? ""];
  }).filter((r) => !text || String(r[0]).toLowerCase().includes(text) || String(r[1]).toLowerCase().includes(text))
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  return csvResponse([...rows, ...list], "students", status);
}
