import Link from "next/link";
import type { Metadata } from "next";
import { requireRole } from "@/lib/session";
import { visibleBatches, visibleStudents, formatDate } from "@/lib/data";
import { createClient } from "@/lib/supabase/server";
import { batchSummary, waitingCounts, pct, rupees } from "@/lib/dashboard";
import { StatTiles } from "../stat-tiles";

type Impact = {
  enrolled: number; completed: number; dropped: number; active: number; ready: number; placed: number; placed_any?: number;
  salary_avg: number | null; salary_median: number | null; english_students: number; english_gain_avg: number | null;
};
export const metadata: Metadata = { title: "Dashboard" };

// Everything here depends on who is signed in, so there is no shared shell to
// prefetch; the page renders per request (loading.tsx covers the wait).
export const instant = false;

export default async function OpsHome() {
  const me = await requireRole("ops", "super_admin");
  const supabase = await createClient();
  const [batches, students, impactRes, access, summary, waiting, partnerCount, teacherCount] = await Promise.all([
    visibleBatches(), visibleStudents(),
    supabase.rpc("impact_numbers", {}),
    supabase.from("access_request").select("email", { count: "exact", head: true }),
    batchSummary(), waitingCounts(me.profileId),
    supabase.from("partner_org").select("id", { count: "exact", head: true }).eq("active", true).neq("kind", "tqc"),
    supabase.from("profile").select("id", { count: "exact", head: true }).eq("role", "teacher").eq("active", true),
  ]);
  const impact = impactRes.data as Impact | null;
  const ready = students.filter((s) => s.placementReady).length;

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
      <h1>Dashboard</h1>
      <StatTiles tiles={[
        { label: "partners", value: partnerCount.count ?? 0, href: "/admin/partners" },
        { label: "running batches", value: batches.length, href: "/admin/batches" },
        { label: "active students", value: students.length, href: "/students" },
        { label: "teachers", value: teacherCount.count ?? 0, href: "/teachers" },
        { label: "average attendance", value: summary.avgAttendance == null ? "–" : `${summary.avgAttendance}%`, hint: "last 4 weeks", href: "/report" },
        { label: "ready for placement", value: ready, hint: summary.suggested ? `${summary.suggested} more suggested` : undefined, href: "/placement", tone: "ok" },
      ]} />
      <section className="card stack" aria-labelledby="attention">
        <h2 id="attention" style={{ margin: 0 }}>Needs attention</h2>
        <StatTiles tiles={attention} />
      </section>
      {impact && (
        <section className="card stack" aria-labelledby="impact">
          <h2 id="impact" style={{ margin: 0 }}>Impact so far</h2>
          <p className="small muted" style={{ margin: 0 }}>Every batch, all partners. Placed counts only offers the placement team has confirmed, using each student&apos;s latest job stage.</p>
          <StatTiles tiles={[
            { label: "students trained", value: impact.enrolled, hint: `${impact.active} still learning` },
            { label: "completion", value: pct(impact.completed, impact.completed + impact.dropped), hint: `${impact.completed} completed, ${impact.dropped} dropped` },
            { label: "marked ready for placement", value: pct(impact.ready, impact.enrolled), hint: `${impact.ready} students` },
            { label: "of completed students placed", value: pct(impact.placed, impact.completed), hint: `${impact.placed} placed` },
            { label: "average monthly salary", value: rupees(impact.salary_avg), hint: `median ${rupees(impact.salary_median)}` },
            { label: "English improvement", value: impact.english_gain_avg != null ? `${impact.english_gain_avg >= 0 ? "+" : ""}${impact.english_gain_avg} pts` : "–", hint: `first to best interview, ${impact.english_students} students` },
          ]} />
        </section>
      )}
      <section className="card stack">
        <h2>Batches</h2>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Batch</th>
                <th scope="col">Partner</th>
                <th scope="col">Programme</th>
                <th scope="col">Dates</th>
                <th scope="col">Students</th>
                <th scope="col">Ready</th>
              </tr>
            </thead>
            <tbody>
              {batches.map((b) => {
                const rows = students.filter((s) => s.batchId === b.id);
                return (
                  <tr key={b.id}>
                    <td>
                      <Link href={`/batch/${b.id}/plan`}>{b.name}</Link>
                      <div className="small">
                        <Link href={`/batch/${b.id}/people`}>Students</Link> · <Link href={`/batch/${b.id}/attendance`}>Attendance</Link> · <Link href={`/batch/${b.id}/assignments`}>Assignments</Link> · <Link href={`/batch/${b.id}/interviews`}>Interviews</Link> · <Link href={`/batch/${b.id}/feedback`}>Feedback</Link>
                      </div>
                    </td>
                    <td>{b.partnerName}</td>
                    <td className="small">{b.programmeCode}</td>
                    <td className="small">{formatDate(b.startsOn)} to {formatDate(b.endsOn)}</td>
                    <td>{rows.length}</td>
                    <td>{rows.filter((r) => r.placementReady).length}</td>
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
