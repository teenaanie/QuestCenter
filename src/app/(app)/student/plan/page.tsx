import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/session";
import { visibleBatches } from "@/lib/data";
import { getBatch, planForStudent } from "@/lib/plans";
import { materialsByModule } from "@/lib/materials";
import { StatTiles } from "../../stat-tiles";
import { PlanUnits } from "../../batch/[id]/plan/plan-units";
import { fmt } from "../../batch/[id]/plan/fmt";

export const metadata: Metadata = { title: "My plan" };
export const instant = false;

export default async function MyPlan() {
  const me = await requireRole("student");
  const [b] = await visibleBatches();
  const batch = b ? await getBatch(b.id) : null;
  const [plan, materials] = batch
    ? await Promise.all([planForStudent(batch, me.profileId), materialsByModule(batch.programmeId, batch.modules.map((m) => m.title))])
    : [null, undefined];

  if (!batch || !plan) {
    return (
      <div className="card stack">
        <h1>My plan</h1>
        <p>Your teacher hasn&apos;t published your plan yet. It will appear here once it&apos;s approved.</p>
        <p><Link href="/student">← Back</Link></p>
      </div>
    );
  }

  return (
    <>
      <div>
        <p className="small muted"><Link href="/student">← My journey</Link></p>
        <h1>My plan</h1>
        <p className="muted">
          {plan.units.length} {plan.cadence === "weekly" ? "weeks" : "months"} · {fmt(plan.startsOn)} to {fmt(plan.endsOn)}
          {plan.studentId && " · adjusted for you by your teacher"}
        </p>
      </div>
      <StatTiles tiles={[
        { label: "units done", value: `${plan.doneCount} of ${plan.units.length}` },
        { label: plan.pace.unitsBehind > 0 ? `${plan.pace.unitsBehind} to catch up` : "keep going", value: plan.pace.label.charAt(0).toUpperCase() + plan.pace.label.slice(1), tone: plan.pace.unitsBehind > 0 ? "risk" : "ok" },
        { label: "finish date", value: fmt(plan.endsOn, false) },
      ]} />
      {plan.pace.atRisk && (
        <p className="notice error" role="alert">
          You&apos;re {plan.pace.unitsBehind} {plan.cadence === "weekly" ? "weeks" : "months"} behind. Talk to your teacher, or use Talk to Us, so we can help you catch up.
        </p>
      )}
      <PlanUnits units={plan.units} cadence={plan.cadence} mode="student" materials={materials} />
    </>
  );
}
