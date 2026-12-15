import { FoldCard } from "../fold-card";
import { inr, inrPerUsd, monthlyBudgetUsd } from "@/lib/money";
import type { Metadata } from "next";
import Link from "next/link";
import { requireRole, type Me } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { visibleBatches, formatDate, nowMs, todayIST, type BatchRow } from "@/lib/data";
import { batchReport, focusFor, type BatchReport } from "@/lib/report";
import { getBatch, planForStudent } from "@/lib/plans";
import { myAssignments, placementInterviews, STAGES } from "@/lib/tracking";

export const metadata: Metadata = { title: "Weekly report" };
export const instant = false;

const pct = (n: number | null | undefined) => (n == null ? "–" : `${n}%`);
const shift = (iso: string, days: number) => new Date(Date.parse(iso + "T00:00:00Z") + days * 86400_000).toISOString().slice(0, 10);
const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

export default async function ReportPage({ searchParams }: PageProps<"/report">) {
  const me = await requireRole("student", "teacher", "ops", "super_admin", "placement", "partner");
  const sp = await searchParams;
  const today = await todayIST();
  const to = isDate(sp.to) && sp.to <= today ? sp.to : today;
  const from = isDate(sp.from) && sp.from <= to ? sp.from : shift(to, -6);
  const now = await nowMs();
  const allBatches = await visibleBatches();
  const batchFilter = typeof sp.batch === "string" ? sp.batch : "";
  const partnerFilter = typeof sp.partner === "string" ? sp.partner : "";
  const programmeFilter = typeof sp.programme === "string" ? sp.programme : "";
  const partners = [...new Set(allBatches.map((b) => b.partnerName))].sort();
  const programmes = [...new Map(allBatches.flatMap((b) => b.programmeList.map((p) => [p.id, p.code] as const))).entries()];
  const batches = allBatches.filter((b) => (!batchFilter || b.id === batchFilter)
    && (!partnerFilter || b.partnerName === partnerFilter) && (!programmeFilter || b.programmeIds.includes(programmeFilter)));
  // Placement follows alumni too; everyone else reports on students still learning.
  const reports = (await Promise.all(batches.map((b) => batchReport(b, now, { includeCompleted: me.role === "placement" }))))
    .filter((r): r is BatchReport => !!r);

  return (
    <>
      <div>
        <h1>Weekly report</h1>
        <p className="muted">{formatDate(from)} to {formatDate(to)}. Attendance is the last 4 weeks.</p>
      </div>
      {me.role !== "student" && (
        <form className="card small filter-row">
          {partners.length > 1 && (
            <label>Organisation <select name="partner" defaultValue={partnerFilter}>
              <option value="">All</option>
              {partners.map((p) => <option key={p} value={p}>{p}</option>)}
            </select></label>
          )}
          {programmes.length > 1 && (
            <label>Programme <select name="programme" defaultValue={programmeFilter}>
              <option value="">All</option>
              {programmes.map(([id, code]) => <option key={id} value={id}>{code}</option>)}
            </select></label>
          )}
          <label>Batch <select name="batch" defaultValue={batchFilter}>
            <option value="">All my batches</option>
            {allBatches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select></label>
          <label>From <input type="date" name="from" defaultValue={from} max={today} /></label>
          <label>To <input type="date" name="to" defaultValue={to} max={today} /></label>
          <button className="btn secondary" type="submit">Show</button>
        </form>
      )}
      {me.role === "student" && <StudentReport me={me} report={reports[0]} batch={batches[0]} now={now} />}
      {me.role === "teacher" && <TeacherReport reports={reports} from={from} to={to} />}
      {(me.role === "ops" || me.role === "super_admin") && <OpsReport me={me} reports={reports} from={from} to={to} />}
      {me.role === "placement" && <PlacementReport reports={reports} from={from} to={to} />}
      {me.role === "partner" && <PartnerReport reports={reports} />}
    </>
  );
}

async function StudentReport({ me, report, batch, now }: { me: Me; report?: BatchReport; batch?: BatchRow; now: number }) {
  const line = report?.lines.find((l) => l.student.studentId === me.profileId);
  if (!report || !line || !batch) return <p className="card">You aren&apos;t in a batch yet.</p>;
  const full = await getBatch(batch.id);
  const [plan, assignments] = await Promise.all([full ? planForStudent(full, me.profileId) : null, myAssignments(batch.id, me.profileId)]);
  const thisUnit = plan?.units.find((u) => u.state === "current" || u.state === "in_progress" || u.state === "overdue");
  const upcoming = assignments.filter((a) => a.dueAt && Date.parse(a.dueAt) >= now).slice(0, 4);
  const scored = assignments.filter((a) => a.sub?.grade != null).slice(-3).reverse();
  return (
    <>
      <FoldCard id="report-your-focus-this-week" title="Your focus this week" defaultOpen>
        <p style={{ margin: 0 }}>{focusFor(line)}</p>
      </FoldCard>
      <section className="grid cols-3">
        <Stat value={pct(line.attendance?.percent)} label="attendance" warn={line.attendance?.percent != null && line.attendance.percent < report.threshold} />
        <Stat value={plan ? plan.pace.label : "–"} label={plan ? `${plan.doneCount} of ${plan.units.length} plan units done` : "plan not ready yet"} warn={plan?.pace.atRisk} />
        <Stat value={line.bestEnglish != null ? `${line.bestEnglish}%` : "–"} label="best practice English interview" />
      </section>
      <FoldCard id="report-this" title={<>This {plan?.cadence === "monthly" ? "month" : "week"}</>} defaultOpen>
        <p style={{ margin: 0 }}>{thisUnit ? <><strong>{thisUnit.title}</strong> <span className="small muted">· {thisUnit.topics.join(", ")}</span></> : "Nothing scheduled right now."}</p>
        <h3 className="small" style={{ margin: 0 }}>Due soon</h3>
        {upcoming.length ? <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{upcoming.map((a) => <li key={a.id}>{a.title} · {new Date(a.dueAt!).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })}</li>)}</ul> : <p className="small muted" style={{ margin: 0 }}>Nothing due.</p>}
        <h3 className="small" style={{ margin: 0 }}>Latest scores</h3>
        {scored.length ? <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{scored.map((a) => <li key={a.id}>{a.title}: {a.sub!.grade}/{a.maxPoints}</li>)}</ul> : <p className="small muted" style={{ margin: 0 }}>No scores yet.</p>}
        {line.missing > 0 && <p className="notice error small" style={{ margin: 0 }}>{line.missing} assignment{line.missing > 1 ? "s" : ""} missing.</p>}
      </FoldCard>
    </>
  );
}

async function TeacherReport({ reports, from, to }: { reports: BatchReport[]; from: string; to: string }) {
  const supabase = await createClient();
  const ids = reports.flatMap((r) => r.lines.map((l) => l.student.studentId));
  const [{ count: practice }, jobs] = await Promise.all([
    supabase.from("interview_session").select("id", { count: "exact", head: true }).in("student_id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"])
      .gte("started_at", from).lte("started_at", to + "T23:59:59"),
    placementInterviews(),
  ]);
  const jobsInRange = jobs.filter((j) => j.heldOn >= from && j.heldOn <= to && ids.includes(j.studentId)).length;
  return (
    <>
      <section className="grid cols-3">
        <Stat value={String(reports.reduce((a, r) => a + r.atRisk, 0))} label="students at risk" warn />
        <Stat value={String(practice ?? 0)} label="practice interviews in these dates" />
        <Stat value={String(jobsInRange)} label="job interviews logged" />
      </section>
      {reports.map((r) => <BatchSection key={r.batchId} r={r} detail />)}
    </>
  );
}

async function OpsReport({ me, reports, from, to }: { me: Me; reports: BatchReport[]; from: string; to: string }) {
  const supabase = await createClient();
  const [spend, capUsd, rate, support, feedback] = await Promise.all([
    supabase.rpc("ai_month_spend_usd"),
    monthlyBudgetUsd(), inrPerUsd(),
    supabase.rpc("support_counts", { p_since: from }),
    supabase.from("feedback_response").select("id", { count: "exact", head: true }).gte("created_at", from).lte("created_at", to + "T23:59:59"),
  ]);
  const students = reports.reduce((a, r) => a + r.lines.length, 0);
  const atRisk = reports.reduce((a, r) => a + r.atRisk, 0);
  const behind = reports.reduce((a, r) => a + r.lines.filter((l) => l.pace?.atRisk).length, 0);
  const supportRows = (support.data ?? []) as { topic: string; status: string; n: number; overdue: number }[];
  const spent = Number(spend.data ?? 0);
  return (
    <>
      <section className="grid cols-3">
        <Stat value={String(students)} label={`active students in ${reports.length} batches`} />
        <Stat value={String(atRisk)} label={`at risk (${behind} behind plan)`} warn={atRisk > 0} />
        <Stat value={inr(spent * rate)} label={`AI spend this month of ${inr(capUsd * rate)} budget`} warn={spent > capUsd * 0.8} />
      </section>
      <FoldCard id="report-batches" title="Batches" defaultOpen>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Batch</th><th>Partner</th><th>Students</th><th>Attendance</th><th>Assignments handed in</th><th>At risk</th><th>Plan</th></tr></thead>
            <tbody>
              {reports.map((r) => (
                <tr key={r.batchId}>
                  <td><Link href={`/report?batch=${r.batchId}&from=${from}&to=${to}`}>{r.batchName}</Link></td>
                  <td className="small">{r.partnerName}</td>
                  <td>{r.lines.length}</td>
                  <td>{pct(r.avgAttendance)}</td>
                  <td>{pct(r.completionPct)}</td>
                  <td>{r.atRisk > 0 ? <span className="chip risk">{r.atRisk}</span> : 0}</td>
                  <td className="small">{r.planApproved ? `${r.unitsInPlan} units` : <span className="chip warn">not approved</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </FoldCard>
      <section className="grid cols-2">
        <div className="card stack">
          <h2>Talk to Us</h2>
          {supportRows.length === 0 ? <p className="muted small" style={{ margin: 0 }}>No requests in these dates.</p> : (
            <p className="small" style={{ margin: 0 }}>
              {supportRows.reduce((a, r) => a + Number(r.n), 0)} requests ·{" "}
              {supportRows.reduce((a, r) => a + Number(r.overdue), 0)} waiting longer than the target ·{" "}
              <Link href="/talk">open the inbox</Link>
            </p>
          )}
        </div>
        <div className="card stack">
          <h2>Feedback</h2>
          <p className="small" style={{ margin: 0 }}>{feedback.count ?? 0} responses in these dates.</p>
        </div>
      </section>
      {reports.length === 1 && <BatchSection r={reports[0]} detail />}
      {me.role === "super_admin" && <p className="small muted">AI models, caps and budget are on the <Link href="/admin/settings">Settings</Link> page.</p>}
    </>
  );
}

async function PlacementReport({ reports, from, to }: { reports: BatchReport[]; from: string; to: string }) {
  const lines = reports.flatMap((r) => r.lines);
  const ready = lines.filter((l) => l.student.placementReady);
  const jobs = await placementInterviews();
  const newJobs = jobs.filter((j) => j.heldOn >= from && j.heldOn <= to);
  const bands = [
    { label: "Below 40%", n: lines.filter((l) => l.bestEnglish != null && l.bestEnglish < 40).length },
    { label: "40–59%", n: lines.filter((l) => l.bestEnglish != null && l.bestEnglish >= 40 && l.bestEnglish < 60).length },
    { label: "60–79%", n: lines.filter((l) => l.bestEnglish != null && l.bestEnglish >= 60 && l.bestEnglish < 80).length },
    { label: "80% and above", n: lines.filter((l) => l.bestEnglish != null && l.bestEnglish >= 80).length },
    { label: "Not taken yet", n: lines.filter((l) => l.bestEnglish == null).length },
  ];
  return (
    <>
      <section className="grid cols-3">
        <Stat value={String(ready.length)} label="ready for placement" />
        <Stat value={String(newJobs.length)} label="job interviews in these dates" />
        <Stat value={String(jobs.filter((j) => j.stage === "offer" || j.stage === "placed").length)} label="offers so far" />
      </section>
      <section className="grid cols-2">
        <div className="card stack">
          <h2>Pipeline</h2>
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
            {Object.entries(STAGES).map(([k, v]) => <li key={k}>{v}: {jobs.filter((j) => j.stage === k).length}</li>)}
          </ul>
        </div>
        <div className="card stack">
          <h2>Practice English interview scores</h2>
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{bands.map((b) => <li key={b.label}>{b.label}: {b.n}</li>)}</ul>
        </div>
      </section>
      <FoldCard id="report-ready-pool" title="Ready pool" defaultOpen>
        {ready.length === 0 ? <p className="muted" style={{ margin: 0 }}>Nobody is marked ready yet.</p> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Student</th><th>Batch</th><th>Attendance</th><th>Avg assignment score</th><th>Best English</th></tr></thead>
              <tbody>
                {ready.map((l) => (
                  <tr key={l.student.studentId}>
                    <td>{l.student.name}</td><td className="small">{l.student.batchName}</td>
                    <td>{pct(l.attendance?.percent)}</td><td>{pct(l.avgScorePct)}</td><td>{pct(l.bestEnglish)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </FoldCard>
    </>
  );
}

async function PartnerReport({ reports }: { reports: BatchReport[] }) {
  const lines = reports.flatMap((r) => r.lines);
  const jobs = await placementInterviews();
  return (
    <>
      <section className="grid cols-3">
        <Stat value={String(lines.length)} label="students in TQC programmes" />
        <Stat value={String(lines.filter((l) => l.student.placementReady).length)} label="ready for placement" />
        <Stat value={String(jobs.filter((j) => j.stage === "offer" || j.stage === "placed").length)} label="job offers" />
      </section>
      {reports.map((r) => (
        <section key={r.batchId} className="card stack">
          <h2>{r.batchName}</h2>
          <p style={{ margin: 0 }}>
            Attendance {pct(r.avgAttendance)} · assignments handed in {pct(r.completionPct)} ·
            {" "}{r.atRisk} of {r.lines.length} students need extra support
          </p>
        </section>
      ))}
    </>
  );
}

function BatchSection({ r, detail }: { r: BatchReport; detail?: boolean }) {
  const atRisk = r.lines.filter((l) => l.risks.length);
  return (
    <FoldCard id={`report-batch-${r.batchId}`} title={r.batchName} defaultOpen>
      <p className="small" style={{ margin: 0 }}>
        Attendance {pct(r.avgAttendance)} · assignments handed in {pct(r.completionPct)} ·
        {" "}{r.planApproved ? `plan of ${r.unitsInPlan} units` : "plan not approved yet"}
      </p>
      {detail && (atRisk.length === 0 ? <p className="muted small" style={{ margin: 0 }}>Nobody at risk.</p> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Needs attention</th><th>Why</th></tr></thead>
            <tbody>
              {atRisk.map((l) => <tr key={l.student.studentId}><td>{l.student.name}</td><td className="small">{l.risks.join(" · ")}</td></tr>)}
            </tbody>
          </table>
        </div>
      ))}
      <p className="small" style={{ margin: 0 }}>
        <Link href={`/batch/${r.batchId}/attendance`}>Attendance</Link> · <Link href={`/batch/${r.batchId}/assignments`}>Assignments</Link> · <Link href={`/batch/${r.batchId}/plan`}>Plan</Link>
      </p>
    </FoldCard>
  );
}

function Stat({ value, label, warn }: { value: string; label: string; warn?: boolean }) {
  return (
    <div className="card">
      <div className="stat" style={warn ? { color: "var(--red-700)" } : undefined}>{value}</div>
      <p className="small muted" style={{ margin: 0 }}>{label}</p>
    </div>
  );
}
