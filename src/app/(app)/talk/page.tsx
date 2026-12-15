import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { getSetting } from "@/lib/data";
import { TOPIC, STATUS, when, type RequestRow } from "./shared";
import { pageRows, searchText, pageOf, ilikeText, pageHref, clearHref, str } from "@/lib/list-params";
import { ListSearch } from "../list-search";
import { ListFoot } from "../list-more";

async function nowMs() {
  return Date.now();
}

export const metadata: Metadata = { title: "Talk to Us inbox" };
export const instant = false;

const FILTERS = [
  ["open", "Open"],
  ["sent", "Waiting for us"],
  ["replied", "Replied"],
  ["closed", "Closed"],
] as const;

export default async function Inbox({ searchParams }: PageProps<"/talk">) {
  const me = await requireRole("ops", "super_admin", "teacher", "placement");
  const sp = await searchParams;
  const show = str(sp.show) || "open";
  const search = searchText(sp);
  const topic = str(sp.topic);
  const pg = pageOf(sp);
  const supabase = await createClient();
  let q = supabase.from("support_request")
    .select("*, student:student_id(full_name), assignee:assigned_to(full_name)")
    .order("flagged", { ascending: false }).order("updated_at", { ascending: false }).range(pg.from, pg.to);
  if (show === "open") q = q.neq("status", "closed");
  else if (["sent", "replied", "closed"].includes(show)) q = q.eq("status", show);
  if (topic && topic in TOPIC) q = q.eq("topic", topic);
  if (search) {
    // Subject, or the student's name: find matching students first.
    const safe = ilikeText(search);
    const { data: who } = await supabase.from("profile").select("id").eq("role", "student").ilike("full_name", `%${safe}%`).limit(200);
    const ids = (who ?? []).map((w) => w.id);
    q = q.or(ids.length ? `subject.ilike.%${safe}%,student_id.in.(${ids.join(",")})` : `subject.ilike.%${safe}%`);
  }
  const [{ data: found }, days] = await Promise.all([q, getSetting<number>("support.response_days", 2)]);
  const { rows: data, hasNext: hasMore } = pageRows(found);
  const keep = (extra: Record<string, string>) => {
    const p = new URLSearchParams(Object.entries({ q: search, topic, ...extra }).filter(([, v]) => v));
    return `/talk${p.size ? `?${p}` : ""}`;
  };
  const rows = (data ?? []) as (RequestRow & { student: { full_name: string } | null; assignee: { full_name: string } | null })[];
  const dueBefore = new Date(await nowMs() - days * 86400_000).toISOString();
  const isOps = me.role === "ops" || me.role === "super_admin";

  return (
    <>
      <div>
        <h1>Talk to Us</h1>
        <p className="muted">
          {me.role === "super_admin" ? "Every student request, including feedback about teachers, which only founders see."
            : isOps ? "Every student request except feedback about teachers (that goes to the founders). Assign one to a teacher or the placement team, or reply yourself."
            : "Requests TQC has asked you to help with."}
          {" "}Target: a first reply within {days} working days.
        </p>
      </div>
      <nav className="nav" aria-label="Filter" style={{ gap: 6 }}>
        {FILTERS.map(([k, l]) => (
          <Link key={k} href={keep({ show: k })} aria-current={show === k ? "page" : undefined}>{l}</Link>
        ))}
      </nav>
      <form className="card list-filters" method="get">
        <ListSearch value={search} label="Subject or student" placeholder="Type part of a subject or a student's name" />
        <label className="small" style={{ flex: "1 1 160px" }}>Topic <select name="topic" defaultValue={topic}>
          <option value="">All topics</option>
          {Object.entries(TOPIC).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select></label>
        <input type="hidden" name="show" value={show} />
        <button className="btn primary" type="submit">Apply filters</button>
      </form>
      {rows.length === 0 ? (
        search || topic || pg.page > 1
          ? <ListFoot page={pg.page} shown={0} hasNext={false} prevHref={pageHref("/talk", { ...sp, show }, pg.page - 1)} nextHref="" searching={!!search} clearHref={clearHref("/talk", sp)} />
          : <p className="card">Nothing here.</p>
      ) : (
        <div className="card" style={{ padding: 0, overflowX: "auto" }}>
          <table className="table">
            <thead><tr><th>Request</th><th>Student</th><th>Status</th>{isOps && <th>With</th>}<th>Updated</th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const late = !r.first_response_at && r.status !== "closed" && r.created_at < dueBefore;
                return (
                  <tr key={r.id}>
                    <td>
                      {r.flagged && <span className="chip risk" style={{ marginRight: 6 }}>Urgent</span>}
                      <Link href={`/talk/${r.id}`}>{r.subject}</Link>
                      <div className="small muted">{TOPIC[r.topic]}{r.mode === "call" && ` · wants a call${r.preferred_time ? ` (${r.preferred_time})` : ""}`}{r.founder_only && " · founders only"}</div>
                    </td>
                    <td>{r.student?.full_name}</td>
                    <td>
                      <span className={`chip ${STATUS[r.status].chip}`}>{STATUS[r.status].label}</span>
                      {late && <div className="small" style={{ color: "var(--red-700)" }}>Past {days}-day target</div>}
                    </td>
                    {isOps && <td className="small">{r.assignee?.full_name ?? "TQC team"}</td>}
                    <td className="small">{when(r.updated_at)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > 0 && (hasMore || pg.page > 1) && (
        <ListFoot page={pg.page} shown={rows.length} hasNext={hasMore} prevHref={pageHref("/talk", { ...sp, show }, pg.page - 1)} nextHref={pageHref("/talk", { ...sp, show }, pg.page + 1)} searching={!!search} clearHref={clearHref("/talk", sp)} />
      )}
    </>
  );
}
