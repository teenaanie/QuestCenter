import Link from "next/link";
import type { Metadata } from "next";
import { requireRole } from "@/lib/session";
import { visibleBatches, todayIST } from "@/lib/data";
import { createClient } from "@/lib/supabase/server";
import { batchSummary, waitingCounts, pct, rupees } from "@/lib/dashboard";
import { StatTiles } from "../stat-tiles";
import { BatchChart, batchBars } from "../batch-chart";

type Impact = {
  enrolled: number; completed: number; dropped: number; active: number; ready: number; placed: number; placed_any?: number;
  salary_avg: number | null; salary_median: number | null; english_students: number; english_gain_avg: number | null;
};
export const metadata: Metadata = { title: "Dashboard" };

// Everything here depends on who is signed in, so there is no shared shell to
// prefetch; the page renders per request (loading.tsx covers the wait).
export const instant = false;

export default async function OpsHome({ searchParams }: PageProps<"/ops">) {
  const me = await requireRole("ops", "super_admin");
  const supabase = await createClient();
  // "Hide sample data" leaves out demo batches, partners and people (0037).
  const realOnly = (await searchParams).sample === "hide";
  const enrolments = () => {
    const q = supabase.from("enrolment").select("id, batch:batch_id!inner(is_sample)", { count: "exact", head: true }).eq("status", "active");
    return realOnly ? q.eq("batch.is_sample", false) : q;
  };
  const partnersQ = supabase.from("partner_org").select("id", { count: "exact", head: true }).eq("active", true).neq("kind", "tqc");
  const teachersQ = supabase.from("profile").select("id", { count: "exact", head: true }).eq("role", "teacher").eq("active", true);
  // Counts come straight from the database (head + exact count), so they stay right past the 200-row list limit.
  const [batches, today, studentCount, readyCount, impactRes, access, summary, waiting, partnerCount, teacherCount] = await Promise.all([
    visibleBatches().then((all) => (realOnly ? all.filter((b) => !b.isSample) : all)), todayIST(),
    enrolments(),
    enrolments().eq("placement_ready", true),
    supabase.rpc("impact_numbers", { p_real_only: realOnly }),
    supabase.from("access_request").select("email", { count: "exact", head: true }),
    batchSummary({ realOnly }), waitingCounts(me.profileId),
    realOnly ? partnersQ.eq("is_sample", false) : partnersQ,
    realOnly ? teachersQ.eq("is_sample", false) : teachersQ,
  ]);
  const impact = impactRes.data as Impact | null;
  const ready = readyCount.count ?? 0;
  // A batch is running between its start and end dates; one not started yet is "starting soon".
  const running = batches.filter((b) => b.startsOn <= today && today <= b.endsOn).length;
  const upcoming = batches.filter((b) => b.startsOn > today).length;

  const attention = [
    { label: "Talk to Us waiting for a reply", value: waiting.talkWaiting, href: "/talk", tone: waiting.talkWaiting ? "warn" as const : undefined },
    { label: "students at risk", value: summary.atRisk, hint: "low attendance or missing work", href: "/report", tone: summary.atRisk ? "risk" as const : undefined },
    { label: "join requests to approve", value: waiting.joinRequests, href: "/students", tone: waiting.joinRequests ? "warn" as const : undefined },
    { label: "people asking to be added", value: access.count ?? 0, href: "/students?access=1", tone: access.count ? "warn" as const : undefined },
    { label: "learning plans to approve", value: waiting.plansToApprove, href: "/admin/batches", tone: waiting.plansToApprove ? "warn" as const : undefined },
    { label: "job offers to confirm", value: waiting.offersToConfirm, href: "/placement/interviews", tone: waiting.offersToConfirm ? "warn" as const : undefined },
  ];

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 8 }}>
        <h1 style={{ margin: 0 }}>Dashboard</h1>
        <p className="small" style={{ margin: 0 }}>
          {realOnly ? <>Showing real data only · <Link href="/ops">Show sample data</Link></> : <>Includes sample data · <Link href="/ops?sample=hide">Hide sample data</Link></>}
        </p>
      </div>
      <section className="card stack" aria-labelledby="glance">
        <h2 id="glance" style={{ margin: 0 }}>At a glance</h2>
        <StatTiles tiles={[
        { label: "partners", value: partnerCount.count ?? 0, hint: "plus TQC's own batches", href: "/admin/partners" },
        { label: "running batches", value: running, hint: upcoming ? `${upcoming} starting soon` : undefined, href: "/admin/batches" },
        { label: "active students", value: studentCount.count ?? 0, href: "/students" },
        { label: "teachers", value: teacherCount.count ?? 0, href: "/teachers" },
        { label: "average attendance", value: summary.avgAttendance == null ? "–" : `${summary.avgAttendance}%`, hint: "last 4 weeks", href: "/report" },
        { label: "ready for placement", value: ready, hint: summary.suggested ? `${summary.suggested} more suggested` : undefined, href: "/placement", tone: "ok" },
        ]} />
      </section>
      <section className="card stack" aria-labelledby="attention">
        <h2 id="attention" style={{ margin: 0 }}>Needs attention</h2>
        <StatTiles tiles={attention} />
      </section>
      {impact && (
        <section className="card stack" aria-labelledby="impact">
          <h2 id="impact" style={{ margin: 0 }}>Impact so far</h2>
          <p className="small muted" style={{ margin: 0 }}>{realOnly ? "Real batches only." : "Every batch, all partners, including sample data."} Placed counts only offers the placement team has confirmed, using each student&apos;s latest job stage.</p>
          <StatTiles tiles={[
            { label: "students trained", value: impact.enrolled, hint: `${impact.active} still learning`, href: "/students?status=all" },
            { label: "completion", value: pct(impact.completed, impact.completed + impact.dropped), hint: `${impact.completed} completed, ${impact.dropped} dropped` },
            { label: "marked ready for placement", value: pct(impact.ready, impact.enrolled), hint: `${impact.ready} students` },
            { label: "of completed students placed", value: pct(impact.placed, impact.completed), hint: `${impact.placed} placed` },
            { label: "average monthly salary", value: rupees(impact.salary_avg), hint: `median ${rupees(impact.salary_median)}` },
            { label: "English improvement", value: impact.english_gain_avg != null ? `${impact.english_gain_avg >= 0 ? "+" : ""}${impact.english_gain_avg} pts` : "–", hint: `first to best interview, ${impact.english_students} students` },
          ]} />
        </section>
      )}
      <section className="card">
        <BatchChart bars={batchBars(summary.reports, (id) => `/batch/${id}`)} />
        <p className="small muted" style={{ margin: "12px 0 0" }}>The full list with dates and links is under <Link href="/admin/batches">All batches</Link>.</p>
      </section>
    </>
  );
}
