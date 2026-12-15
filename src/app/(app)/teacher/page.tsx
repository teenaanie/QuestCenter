import Link from "next/link";
import { SampleTag } from "../sample-tag";
import type { Metadata } from "next";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { visibleBatches, visibleStudents, formatDate } from "@/lib/data";
import { BatchChart, batchBars } from "../batch-chart";
import { StatTiles } from "../stat-tiles";
import { batchSummary, waitingCounts } from "@/lib/dashboard";

export const metadata: Metadata = { title: "Dashboard" };

// Everything here depends on who is signed in, so there is no shared shell to
// prefetch; the page renders per request (loading.tsx covers the wait).
export const instant = false;

export default async function TeacherHome() {
  const me = await requireRole("teacher");
  const [batches, students, summary, waiting] = await Promise.all([
    visibleBatches(), visibleStudents(), batchSummary(), waitingCounts(me.profileId),
  ]);
  const supabase = await createClient();
  const { data: links } = batches.length
    ? await supabase.from("batch_resource").select("batch_id, url").eq("kind", "classroom").eq("active", true).in("batch_id", batches.map((b) => b.id))
    : { data: [] };
  const classroom = new Map((links ?? []).map((l) => [l.batch_id, l.url as string]));

  /** With one batch, tiles open that batch's pages; with several, the report. */
  const one = batches.length === 1 ? batches[0].id : null;
  return (
    <>
      <h1>Hello, {me.name.split(" ")[0]}</h1>
      {batches.length === 0 && <p className="card">You haven&apos;t been assigned to a batch yet. Contact your partner or TQC.</p>}
      {batches.length > 0 && (
        <section className="card stack" aria-labelledby="glance">
          <h2 id="glance" style={{ margin: 0 }}>At a glance</h2>
          <StatTiles tiles={[
            { label: "my students", value: students.length, hint: `${batches.length} ${batches.length === 1 ? "batch" : "batches"}`, href: one ? `/batch/${one}/people` : "/report" },
            { label: "average attendance", value: summary.avgAttendance == null ? "–" : `${summary.avgAttendance}%`, hint: "last 4 weeks", href: "/report",
              tone: summary.avgAttendance != null && summary.avgAttendance < 75 ? "warn" : undefined },
            { label: "assignments not handed in", value: summary.missingWork, href: "/report", tone: summary.missingWork ? "warn" : undefined },
            { label: "ready for placement", value: summary.ready, hint: summary.suggested ? `${summary.suggested} more suggested` : undefined, tone: "ok", href: one ? `/batch/${one}/people` : "/report" },
          ]} />
        </section>
      )}
      {batches.length > 0 && (
        <section className="card stack" aria-labelledby="attention">
          <h2 id="attention" style={{ margin: 0 }}>Needs attention</h2>
          <StatTiles tiles={[
            { label: "students at risk", value: summary.atRisk, hint: "low attendance, missing work or behind plan", href: "/report", tone: summary.atRisk ? "risk" : undefined },
            { label: "Talk to Us for me", value: waiting.talkMine, href: "/talk", tone: waiting.talkMine ? "warn" : undefined },
            { label: "join requests", value: waiting.joinRequests, href: one ? `/batch/${one}/people` : undefined, tone: waiting.joinRequests ? "warn" : undefined },
            { label: "plans to approve", value: waiting.plansToApprove, href: one ? `/batch/${one}/plan` : undefined, tone: waiting.plansToApprove ? "warn" : undefined },
          ]} />
        </section>
      )}
      {batches.length > 0 && <section className="card"><BatchChart bars={batchBars(summary.reports, (id) => `/batch/${id}`)} title="My batches at a glance" /></section>}
      {batches.length > 0 && <h2 style={{ margin: "8px 0 0" }}>My batches</h2>}
      {batches.map((b) => {
        const rows = students.filter((s) => s.batchId === b.id);
        return (
          <section key={b.id} className="card stack">
            <div>
              <h2><Link href={`/batch/${b.id}`}>{b.name}</Link><SampleTag on={b.isSample} /></h2>
              <p className="small muted">
                {b.partnerName} · {b.programmeTitle} · {formatDate(b.startsOn)} to {formatDate(b.endsOn)} · {rows.length} students
              </p>
            </div>
            <p style={{ margin: 0, display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Link className="btn primary" href={`/batch/${b.id}`}>Open batch</Link>
              <Link className="btn secondary" href={`/batch/${b.id}/people`}>Students ({rows.length})</Link>
              <Link className="btn secondary" href={`/batch/${b.id}/attendance`}>Take attendance</Link>
              {classroom.get(b.id) && (
                <a className="btn secondary" href={classroom.get(b.id)} target="_blank" rel="noopener noreferrer">Open Google Classroom ↗</a>
              )}
            </p>
          </section>
        );
      })}
    </>
  );
}
