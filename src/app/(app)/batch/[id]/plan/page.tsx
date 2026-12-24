import { Tabs, type TabItem } from "../../../tabs";
import { ListSearch } from "../../../list-search";
import { ListFoot } from "../../../list-more";
import { pageOf, pageHref, clearHref, STUDENT_PAGE } from "@/lib/list-params";
import { FormDialog } from "../../../form-dialog";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/session";
import { getBatch, loadPlan, breaksFor, type PlanView } from "@/lib/plans";
import { visibleStudents } from "@/lib/data";
import { ActionForm } from "../../../action-form";
import { generateBatchPlan, approvePlan, discardDraft, deleteBreak, startPlanFromModules } from "./actions";
import { PlanUnits } from "./plan-units";
import { materialsByModule, type Material } from "@/lib/materials";
import { BreakForm } from "./break-form";
import { fmt } from "./fmt";
import { ProgressGrid } from "./progress-grid";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Learning plan" };
export const instant = false;
// Drafting a plan with Claude can take up to about a minute.
export const maxDuration = 60;

export default async function BatchPlanPage({ params, searchParams }: PageProps<"/batch/[id]/plan">) {
  const me = await requireRole("teacher", "ops", "super_admin");
  const { id } = await params;
  const sp = await searchParams;
  const tab = typeof sp.tab === "string" ? sp.tab : undefined;
  const q = (typeof sp.q === "string" ? sp.q : "").trim().toLowerCase();
  const batch = await getBatch(id);
  if (!batch) notFound();

  const [approved, draft, breaks, students, materials] = await Promise.all([
    loadPlan(batch, { which: "approved" }),
    loadPlan(batch, { which: "draft" }),
    breaksFor(batch),
    visibleStudents({ batchId: batch.id }),
    materialsByModule(batch.programmeIds, batch.modules.map((m) => m.title)),
  ]);
  const isOps = me.role === "ops" || me.role === "super_admin";
  const supabase = await createClient();
  const { data: own } = approved
    ? await supabase.from("learning_plan").select("student_id").eq("batch_id", batch.id).eq("status", "approved").not("student_id", "is", null)
    : { data: [] };
  const ownPlans = new Set((own ?? []).map((r) => r.student_id as string));

  const unit = batch.cadence === "weekly" ? "week" : "month";
  const studentRows = students.map((s) => ({ id: s.studentId, name: s.name }));
  const found = students.filter((s) => !q || s.name.toLowerCase().includes(q));
  const { page, from } = pageOf(sp, STUDENT_PAGE);
  const shown = found.slice(from, from + STUDENT_PAGE);
  const planPath = `/batch/${batch.id}/plan`;
  const adjustSp = { ...sp, tab: "adjust" };

  const tabs: TabItem[] = [
    {
      id: "plan", label: "Plan", badge: draft ? "Draft" : undefined,
      intro: `The ${unit}-by-${unit} plan for the whole batch. A new plan starts as a draft you can edit; students see it only after you approve it.`,
      content: (
        <div className="stack">
          {!approved && !draft && (
            <section className="card stack">
              <div className="list-head">
                <h2 style={{ margin: 0 }}>No plan yet</h2>
                <AddPlan batchId={batch.id} cadence={batch.cadence} code={batch.programmeCode} label="+ Add plan" />
              </div>
              <p style={{ margin: 0 }}>
                Add a {batch.cadence} plan for this batch: let AI draft it, or start from the {batch.programmeCode} modules and fill in the
                details yourself.
              </p>
            </section>
          )}
          {draft && <PlanSection plan={draft} title="Draft for review" batchId={batch.id} />}
          {approved && <PlanSection plan={approved} title="Approved plan (what students see)" batchId={batch.id} hasDraft={!!draft} materials={materials} />}
        </div>
      ),
    },
    ...(approved ? [{
      id: "progress", label: "Progress",
      intro: `Every student against every ${unit} of the approved plan: done, working on it, behind or coming up. Use it to see who needs help.`,
      content: <ProgressGrid plan={approved} batchId={batch.id} students={studentRows} ownPlans={ownPlans} />,
    }] : []),
    {
      id: "breaks", label: "Holidays and breaks", badge: breaks.length || undefined,
      intro: "A holiday, exam period or time away pauses the plan: every later unit moves back and the end date is recalculated. A break can cover this batch, a whole organisation or one student (for example sick leave).",
      content: (
        <section className="card stack">
          <div className="list-head">
            <h2 style={{ margin: 0 }}>Breaks</h2>
            <FormDialog label="+ Add break" title="Add a holiday or exam break">
              <BreakForm batchId={batch.id} allowOrg={isOps} students={studentRows} />
            </FormDialog>
          </div>
          {breaks.length === 0 ? (
            <p className="small">No breaks yet.</p>
          ) : (
            <ul className="stack" style={{ listStyle: "none", padding: 0, margin: 0, gap: 6 }}>
              {breaks.map((b) => (
                <li key={b.id} style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                  <span>
                    <strong>{b.label}</strong> <span className="small muted">({b.kind}, {b.scope}{b.student_id ? `: ${students.find((s) => s.studentId === b.student_id)?.name ?? "a student"}` : ""})</span>
                    <br />
                    <span className="small">{fmt(b.starts_on)} to {fmt(b.ends_on)}</span>
                  </span>
                  {(b.scope !== "organisation" || isOps) && (
                    <ActionForm action={deleteBreak} hidden={{ breakId: b.id }} label="Remove" pendingLabel="Removing…" confirm={`Remove ${b.label}? Later units will move back.`} />
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      ),
    },
    ...(approved ? [{
      id: "adjust", label: "Adjust for a student",
      intro: "For a student who needs a different pace, such as extra practice, a faster track or time away. Pick a student; Claude suggests changes from their level and any days away, and you review and approve them.",
      content: (
        <section className="card stack">
          <ListSearch value={q} label="Find a student" placeholder="Type part of a name" />
          {found.length === 0 ? <p className="small muted" style={{ margin: 0 }}>No student matches that search.</p> : (
            <ul className="stack" style={{ listStyle: "none", padding: 0, margin: 0, gap: 4 }}>
              {shown.map((s) => (
                <li key={s.studentId}>
                  <Link href={`/batch/${batch.id}/plan/student/${s.studentId}`}>{s.name}</Link>{" "}
                  <span className="small muted">
                    {[s.background.english_level && `English ${s.background.english_level}`, s.background.assessment_score !== undefined && `score ${s.background.assessment_score}`].filter(Boolean).join(", ")}
                  </span>
                  {ownPlans.has(s.studentId) && <span className="chip ok" style={{ marginLeft: 6 }}>Adjusted plan</span>}
                </li>
              ))}
            </ul>
          )}
          {found.length > 0 && <ListFoot page={page} size={STUDENT_PAGE} shown={shown.length} hasNext={found.length > from + STUDENT_PAGE}
            prevHref={pageHref(planPath, adjustSp, page - 1)} nextHref={pageHref(planPath, adjustSp, page + 1)} searching={!!q} clearHref={clearHref(planPath, adjustSp)} />}
        </section>
      ),
    }] : []),
  ];

  return (
    <>
      <div>
        <p className="small muted"><Link href={isOps ? "/ops" : "/teacher"}>← Back</Link></p>
        <h1>Learning plan</h1>
        <p className="muted">
          {batch.name} · {batch.programmeTitle} · {batch.cadence} plan · batch runs {fmt(batch.startsOn)} to {fmt(batch.endsOn)}
        </p>
      </div>

      <Tabs urlKey="tab" initial={tab} tabs={tabs} />
    </>
  );
}

function PlanSection({ plan, title, batchId, hasDraft, materials }: { plan: PlanView; title: string; batchId: string; hasDraft?: boolean; materials?: Map<string, Material[]> }) {
  const draft = plan.status === "draft";
  return (
    <section className={`card stack${draft ? " accent" : ""}`}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div>
          <h2>{title}</h2>
          <p className="small muted" style={{ margin: 0 }}>
            {plan.units.length} {plan.cadence === "weekly" ? "weeks" : "months"} · {fmt(plan.startsOn)} to {fmt(plan.endsOn)}
            {plan.approvedAt && ` · approved ${new Date(plan.approvedAt).toLocaleDateString("en-IN")}`}
          </p>
        </div>
        {draft && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-start" }}>
            <ActionForm action={approvePlan} hidden={{ planId: plan.id }} label="Approve plan" pendingLabel="Approving…" variant="primary" />
            <ActionForm action={discardDraft} hidden={{ planId: plan.id }} label="Discard draft" pendingLabel="Discarding…" confirm="Discard this draft?" />
          </div>
        )}
        {!draft && !hasDraft && (
          <AddPlan batchId={batchId} label="+ New version" />
        )}
      </div>
      {plan.summary && <p className="small" style={{ margin: 0 }}>{plan.summary}</p>}
      <PlanUnits units={plan.units} cadence={plan.cadence} mode={draft ? "edit" : "view"} materials={draft ? undefined : materials} />
    </section>
  );
}

/** Two ways to start a plan: AI drafts it, or the course modules spread over the batch's dates. */
function AddPlan({ batchId, label, cadence, code }: { batchId: string; label: string; cadence?: string; code?: string }) {
  return (
    <FormDialog label={label} title="Add a plan">
      <div className="stack" style={{ gap: 16 }}>
        <div className="stack" style={{ gap: 6 }}>
          <h3 style={{ margin: 0 }}>Draft with AI</h3>
          <p className="small muted" style={{ margin: 0 }}>
            Claude writes a {cadence ?? "weekly or monthly"} plan from the {code ?? "programme"} modules, the dates, any breaks and the batch&apos;s
            mix of English levels and scores. No student names are sent.
          </p>
          <ActionForm action={generateBatchPlan} hidden={{ batchId }} label="Draft with AI" pendingLabel="Drafting…" variant="primary" note="This takes up to a minute." />
        </div>
        <div className="stack" style={{ gap: 6, borderTop: "1px solid var(--line)", paddingTop: 14 }}>
          <h3 style={{ margin: 0 }}>Start from the course modules</h3>
          <p className="small muted" style={{ margin: 0 }}>
            No AI. Each module gets weeks or months in line with its hours, with its topics shared out. You add outcomes and tips.
          </p>
          <ActionForm action={startPlanFromModules} hidden={{ batchId }} label="Start from modules" pendingLabel="Building…" />
        </div>
      </div>
    </FormDialog>
  );
}
