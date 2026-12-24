import { FoldCard } from "../../../../../fold-card";
import { FormDialog } from "../../../../../form-dialog";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/session";
import { getBatch, loadPlan, breaksFor } from "@/lib/plans";
import { visibleStudents } from "@/lib/data";
import { ActionForm } from "../../../../../action-form";
import { generateStudentPlan, approvePlan, discardDraft, deleteBreak } from "../../actions";
import { PlanUnits } from "../../plan-units";
import { BreakForm } from "../../break-form";
import { fmt } from "../../fmt";

export const metadata: Metadata = { title: "Student plan" };
export const instant = false;
export const maxDuration = 60;

export default async function StudentPlanPage({ params }: PageProps<"/batch/[id]/plan/student/[studentId]">) {
  await requireRole("teacher", "ops", "super_admin");
  const { id, studentId } = await params;
  const batch = await getBatch(id);
  if (!batch) notFound();
  const student = (await visibleStudents({ batchId: batch.id })).find((s) => s.studentId === studentId);
  if (!student) notFound();

  const [batchPlan, approved, draft, breaks] = await Promise.all([
    loadPlan(batch, { which: "approved" }),
    loadPlan(batch, { which: "approved", studentId, progressFor: studentId }),
    loadPlan(batch, { which: "draft", studentId }),
    breaksFor(batch, studentId),
  ]);
  const ownBreaks = breaks.filter((b) => b.scope === "student");
  const following = approved ?? (batchPlan ? await loadPlan(batch, { which: "approved", progressFor: studentId }) : null);
  const b = student.background;

  return (
    <>
      <div>
        <p className="small muted"><Link href={`/batch/${batch.id}/plan`}>← Batch plan</Link></p>
        <h1>{student.name}</h1>
        <p className="muted">
          {[b.degree, b.year, b.english_level && `English ${b.english_level}`, b.assessment_score !== undefined && `assessment ${b.assessment_score}/100`].filter(Boolean).join(" · ")}
        </p>
      </div>

      {following && (
        <section className="grid cols-3">
          <div className="card"><div className="stat">{following.doneCount}/{following.units.length}</div><p className="small muted">units done</p></div>
          <div className="card"><div className="stat" style={{ textTransform: "capitalize" }}>{following.pace.label}</div><p className="small muted">{following.pace.unitsBehind > 0 ? `${following.pace.unitsBehind} behind` : "against the plan"}</p></div>
          <div className="card"><div className="stat">{following.pace.atRisk ? "Yes" : "No"}</div><p className="small muted">at risk</p></div>
        </section>
      )}

      {!batchPlan && <p className="card">Approve the batch plan first. Then you can adjust it for this student.</p>}

      {batchPlan && !draft && (
        <FoldCard id="splan-status" title={<>{approved ? "This student has an adjusted plan" : "Following the batch plan"}</>} defaultOpen>
          <p className="small">
            Claude can suggest changes for {student.name.split(" ")[0]} from their level, keeping the same number of units so they finish with the batch.
            Only their level and any days away are sent, not their name or the reason.
          </p>
          <ActionForm action={generateStudentPlan} hidden={{ batchId: batch.id, studentId }} label="Suggest an adjustment with AI" pendingLabel="Thinking…" variant="primary" note="Up to a minute." />
        </FoldCard>
      )}

      {draft && (
        <section className="card accent stack">
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
            <h2>Suggested adjustment</h2>
            <div style={{ display: "flex", gap: 8 }}>
              <ActionForm action={approvePlan} hidden={{ planId: draft.id }} label="Approve for this student" pendingLabel="Approving…" variant="primary" />
              <ActionForm action={discardDraft} hidden={{ planId: draft.id }} label="Discard" pendingLabel="Discarding…" />
            </div>
          </div>
          {draft.summary && <p className="small" style={{ margin: 0 }}>{draft.summary}</p>}
          <PlanUnits units={draft.units} cadence={draft.cadence} mode="edit" />
        </section>
      )}

      <FoldCard id="splan-breaks-for-this-student-only" title="Breaks for this student only" actions={<>
          <FormDialog label="+ Add break" title={`Add a break for ${student.name.split(" ")[0]}`}>
            <BreakForm batchId={batch.id} allowOrg={false} fixedStudentId={studentId} />
          </FormDialog>
        </>}>
        {ownBreaks.length === 0 ? <p className="small">None. Batch and organisation breaks still apply.</p> : (
          <ul className="stack" style={{ listStyle: "none", padding: 0, margin: 0, gap: 6 }}>
            {ownBreaks.map((x) => (
              <li key={x.id} style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
                <span><strong>{x.label}</strong> <span className="small">{fmt(x.starts_on)} to {fmt(x.ends_on)}</span></span>
                <ActionForm action={deleteBreak} hidden={{ breakId: x.id }} label="Remove" pendingLabel="Removing…" />
              </li>
            ))}
          </ul>
        )}
      </FoldCard>

      {following && (
        <FoldCard id="splan-plan" title={<>{approved ? "Their approved plan" : "The batch plan they follow"}</>} defaultOpen>
          <PlanUnits units={following.units} cadence={following.cadence} mode="view" />
        </FoldCard>
      )}
    </>
  );
}
