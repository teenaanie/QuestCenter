import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/session";
import { visibleStudents } from "@/lib/data";
import { placementInterviews } from "@/lib/tracking";
import { StatTiles } from "../stat-tiles";
import { BatchChart, batchBars } from "../batch-chart";
import { batchSummary } from "@/lib/dashboard";

export const metadata: Metadata = { title: "Dashboard" };

// Everything here depends on who is signed in, so there is no shared shell to
// prefetch; the page renders per request (loading.tsx covers the wait).
export const instant = false;

/** A partner's dashboard: numbers and one chart; the lists are on Our students. */
export default async function PartnerHome() {
  await requireRole("partner");
  const [alumni, jobs, summary] = await Promise.all([
    visibleStudents({ includeCompleted: true }), placementInterviews(), batchSummary(),
  ]);
  const completed = alumni.filter((s) => s.completed).length;
  const latest = new Map<string, string>();
  for (const j of [...jobs].sort((a, b) => (a.heldOn ?? "").localeCompare(b.heldOn ?? ""))) latest.set(j.studentId, j.stage);
  const placed = [...latest.values()].filter((s) => s === "placed").length;
  const behind = summary.reports.flatMap((r) => r.lines).filter((l) => l.pace?.atRisk).length;

  return (
    <>
      <h1>Dashboard</h1>
      <section className="card stack" aria-labelledby="glance">
        <h2 id="glance" style={{ margin: 0 }}>At a glance</h2>
        <StatTiles tiles={[
          { label: "students learning now", value: summary.students, hint: `${summary.batches.length} ${summary.batches.length === 1 ? "batch" : "batches"}`, href: "/partner/students" },
          { label: "average attendance", value: summary.avgAttendance == null ? "–" : `${summary.avgAttendance}%`, hint: "last 4 weeks", href: "/report",
            tone: summary.avgAttendance != null && summary.avgAttendance < 75 ? "warn" : undefined },
          { label: "took an English mock interview", value: summary.englishTaken, hint: `of ${summary.students}`, href: "/partner/students" },
          { label: "completed the course", value: completed, href: "/partner/students" },
        ]} />
      </section>
      <section className="card stack" aria-labelledby="attention">
        <h2 id="attention" style={{ margin: 0 }}>Needs attention</h2>
        <StatTiles tiles={[
          { label: "students at risk", value: summary.atRisk, hint: "low attendance, missing work or behind plan", href: "/report", tone: summary.atRisk ? "risk" : undefined },
          { label: "behind their learning plan", value: behind, href: "/report", tone: behind ? "warn" : undefined },
          { label: "assignments not handed in", value: summary.missingWork, href: "/report", tone: summary.missingWork ? "warn" : undefined },
        ]} />
      </section>
      <section className="card stack" aria-labelledby="placement">
        <h2 id="placement" style={{ margin: 0 }}>Placement</h2>
        <StatTiles tiles={[
          { label: "ready for placement", value: summary.ready, tone: "ok", href: "/partner/students" },
          { label: "job interviews logged", value: jobs.length, href: "/partner/students#jobs" },
          { label: "placed", value: placed, hint: "latest stage", href: "/partner/students", tone: placed ? "ok" : undefined },
        ]} />
      </section>
      <section className="card">
        <BatchChart bars={batchBars(summary.reports)} title="Our batches" />
        <p className="small muted" style={{ margin: "12px 0 0" }}>Every student, by batch, is on <Link href="/partner/students">Our students</Link>.</p>
      </section>
    </>
  );
}
