import type { Metadata } from "next";
import { requireRole } from "@/lib/session";
import { StatTiles } from "../../stat-tiles";
import { BatchChart, batchBars } from "../../batch-chart";
import { StageChart } from "../stage-chart";
import { awaitingConfirmation, istMonth, loadPlacement } from "../data";
import { PlacementFilters } from "../filters";

export const metadata: Metadata = { title: "Dashboard · Placement" };
export const instant = false;

const rupees = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

/** Placement's dashboard: numbers and charts only; the lists are on their own pages. */
export default async function PlacementDashboard({ searchParams }: PageProps<"/placement/dashboard">) {
  await requireRole("placement", "ops", "super_admin");
  const sp = await searchParams;
  const d = await loadPlacement(sp);
  const ready = d.lines.filter((l) => l.student.placementReady);
  const notReady = d.lines.filter((l) => !l.student.placementReady);
  const suggested = notReady.filter((l) => l.suggested);
  const month = istMonth(d.now);
  const thisMonth = d.interviews.filter((i) => i.heldOn.slice(0, 7) === month).length;
  const awaiting = d.interviews.filter(awaitingConfirmation).length;
  const confirmedPlaced = d.interviews.filter((i) => i.stage === "placed" && i.confirmed);
  const placedStudents = new Set(confirmedPlaced.map((i) => i.studentId)).size;
  const salaries = d.interviews.filter((i) => (i.stage === "placed" || i.stage === "offer") && i.confirmed && i.salary).map((i) => i.salary!);
  const avgSalary = salaries.length ? salaries.reduce((a, b) => a + b, 0) / salaries.length : null;


  return (
    <>
      <h1>Dashboard</h1>
      <PlacementFilters d={d} />
      <section className="card stack" aria-labelledby="glance">
        <h2 id="glance" style={{ margin: 0 }}>At a glance</h2>
        <StatTiles tiles={[
          { label: "Ready for placement", value: ready.length, tone: "ok", href: "/placement" },
          { label: "Suggested, not yet ready", value: suggested.length, href: d.href("/placement", { view: "not-ready" }), tone: suggested.length ? "warn" : undefined },
          { label: "Job interviews this month", value: thisMonth, href: d.href("/placement/interviews") },
          { label: "Offers to confirm", value: awaiting, href: d.href("/placement/interviews", { show: "unconfirmed" }), tone: awaiting ? "warn" : undefined },
          { label: "Placed (confirmed)", value: placedStudents, hint: "students", tone: "ok", href: "/placement/interviews" },
          { label: "Average monthly salary", value: avgSalary != null ? rupees(avgSalary) : "–", hint: salaries.length ? `${salaries.length} confirmed offer${salaries.length === 1 ? "" : "s"}` : "no confirmed offers yet" },
        ]} />
      </section>
      <section className="card stack" aria-labelledby="progress">
        <h2 id="progress" style={{ margin: 0 }}>Job search progress</h2>
        <StageChart interviews={d.interviews} />
      </section>
      <section className="card stack">
        <BatchChart title="Ready for placement, by batch" bars={batchBars(d.reports, (id) => d.href("/placement", { batch: id }))} />
        <p className="small" style={{ margin: 0 }}><a href={d.href("/placement")}>See the ready students →</a></p>
      </section>
    </>
  );
}
