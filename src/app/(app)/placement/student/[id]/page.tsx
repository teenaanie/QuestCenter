import { PagedTable } from "../../../paged";
import { FoldCard } from "../../../fold-card";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { formatDate, nowMs } from "@/lib/data";
import { batchReport } from "@/lib/report";
import { myAssignments, placementInterviews, submissionLabel } from "@/lib/tracking";
import { InterviewLog, AddJobInterview } from "../../interview-log";
import { ReadyToggle } from "../../ready-toggle";
import { ActionForm } from "../../../action-form";
import { FormDialog } from "../../../form-dialog";
import { grantAttempt } from "../../../interview/actions";
import { AddTechnicalResult } from "../../../technical-result";
import { ResumeCard } from "../../../resume";
import { StudentWhatsAppCard } from "../../../student-details/whatsapp-card";

export const metadata: Metadata = { title: "Student · Placement" };
export const instant = false;

const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v);

/**
 * Everything the placement team needs about one student: attendance,
 * assignments, interview scores, job interviews, and who marked them ready.
 */
export default async function PlacementStudent({ params }: PageProps<"/placement/student/[id]">) {
  const me = await requireRole("placement", "ops", "super_admin", "teacher");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const supabase = await createClient();

  const { data: profile } = await supabase.from("profile").select("id, full_name, email").eq("id", id).eq("role", "student").maybeSingle();
  if (!profile) notFound();
  const { data: enrolment } = await supabase.from("enrolment")
    .select("id, status, placement_ready, ready_at, ready_reason, ended_on, batch:batch_id(id, name, partner:partner_id(name)), ready_by:ready_by(full_name)")
    .eq("student_id", id).order("created_at", { ascending: false }).limit(1).maybeSingle();
  const batch = one(enrolment?.batch ?? null) as { id: string; name: string; partner: { name: string } | { name: string }[] | null } | null;
  const partnerName = batch ? one(batch.partner)?.name ?? "" : "";
  const readyBy = one(enrolment?.ready_by ?? null) as { full_name: string } | null;
  const now = await nowMs();

  const [report, assignments, jobs, interviews, phone, att, grants, engAllow, techAllow] = await Promise.all([
    batch ? batchReport({ id: batch.id, partnerName }, now, { includeCompleted: true }) : Promise.resolve(null),
    batch ? myAssignments(batch.id, id) : Promise.resolve([]),
    placementInterviews({ studentId: id }),
    supabase.from("interview_session").select("id, kind, topic_title, attempt_no, state, started_at, ended_at, percent, band, created_at, verified, notes")
      .eq("student_id", id).order("created_at", { ascending: false }).limit(40),
    supabase.rpc("student_contact", { p_student: id }),
    batch ? supabase.from("attendance_session").select("held_on, topic, attendance_mark(student_id, status)")
      .eq("batch_id", batch.id).eq("attendance_mark.student_id", id).order("held_on", { ascending: false }).limit(60) : Promise.resolve({ data: [] }),
    supabase.from("interview_grant").select("id, kind, extra, reason, created_at, granted_by:granted_by(full_name)")
      .eq("student_id", id).order("created_at", { ascending: false }),
    supabase.rpc("interview_allowance", { p_student: id, p_kind: "english" }),
    supabase.rpc("interview_allowance", { p_student: id, p_kind: "technical" }),
  ]);
  const sessions = interviews.data ?? [];
  const scored = sessions.filter((s) => s.state === "scored");
  const english = sessions.filter((s) => s.kind === "english");
  const technical = sessions.filter((s) => s.kind === "technical");
  const allowance = (r: { data: unknown }) => {
    const row = (Array.isArray(r.data) ? r.data[0] : r.data) as { used: number; allowed: number } | null;
    return row ? `${row.used} of ${row.allowed} attempts used` : null;
  };
  const englishState = (s: (typeof sessions)[number]) =>
    s.state === "scored" ? <><span className="chip ok">Finished</span> {s.percent}%{s.band && ` · ${s.band}`}</>
      : s.state === "abandoned" ? <span className="chip">Abandoned</span>
        : s.state === "active" ? <span className="chip warn">In progress</span>
          : <span className="chip">Not finished</span>;
  const line = report?.lines.find((l) => l.student.studentId === id) ?? null;
  const founder = me.role === "super_admin";

  return (
    <>
      <p className="small"><a href="/placement">← Placement</a></p>
      <h1>{profile.full_name}</h1>
      <p className="muted" style={{ marginTop: 0 }}>
        {batch ? <>{partnerName} › <a href={`/batch/${batch.id}`}>{batch.name}</a></> : "No batch"}
        {enrolment?.status && enrolment.status !== "active" && <> · <span className="chip">{enrolment.status}</span></>}
        {" · "}<a href={`mailto:${profile.email}`}>{profile.email}</a>
        {typeof phone.data === "string" && phone.data && <> · <a href={`tel:${phone.data}`}>{phone.data.replace("+91", "")}</a></>}
        {me.role !== "placement" && <> · <a href={`/students/${id}/details`}>Details</a></>}
      </p>

      {me.role !== "placement" && <StudentWhatsAppCard studentId={id} studentName={profile.full_name} batch={batch ? { id: batch.id, name: batch.name } : null} sender={me.name} today={new Date(now).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })} />}
      <ResumeCard studentId={id} />

      <FoldCard id="pstudent-placement-readiness" title="Placement readiness" defaultOpen>
        {enrolment?.placement_ready
          ? <p style={{ margin: 0 }}><span className="chip ok">Ready for placement</span> Marked by {readyBy?.full_name ?? "a teacher"}{enrolment.ready_at && ` on ${formatDate(enrolment.ready_at.slice(0, 10))}`}.{enrolment.ready_reason && ` “${enrolment.ready_reason}”`}</p>
          : <p style={{ margin: 0 }}>Not marked ready yet.{line?.suggested && <> <span className="chip warn">Suggested</span> They meet the thresholds in Settings.</>}</p>}
        {founder && enrolment && <ReadyToggle enrolmentId={enrolment.id} ready={enrolment.placement_ready} name={profile.full_name} suggested={line?.suggested} />}
      </FoldCard>

      <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }}>
        <FoldCard id="pstudent-attendance" title="Attendance" defaultOpen>
          <p style={{ margin: 0, fontSize: "1.6rem" }}>{line?.attendance?.percent != null ? `${line.attendance.percent}%` : "–"}</p>
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
            {(att.data ?? []).slice(0, 10).map((s) => {
              const m = (s.attendance_mark as { status: string }[] | null)?.[0];
              return <li key={s.held_on}>{formatDate(s.held_on)}{s.topic && ` · ${s.topic}`}: {m?.status ?? "not marked"}</li>;
            })}
          </ul>
        </FoldCard>
        <FoldCard id="pstudent-interview-scores" title="Interview scores" defaultOpen>
          {scored.length === 0 ? <p className="muted" style={{ margin: 0 }}>No scored interviews yet.</p> : (
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {scored.map((s) => (
                <li key={s.id}>
                  {s.kind === "english" ? <a href={`/interview/${s.id}`}>English attempt {s.attempt_no}</a> : `Technical attempt ${s.attempt_no}`}: {s.percent}%{s.band && ` · ${s.band}`}
                  {!s.verified && <span className="small muted"> (unverified)</span>}
                </li>
              ))}
            </ul>
          )}
        </FoldCard>
      </div>

      <section className="card stack" aria-labelledby="practice-h">
        <div className="list-head">
          <h2 id="practice-h" style={{ margin: 0 }}>English practice and mock interviews</h2>
          <div className="list-head-actions">
            <AddTechnicalResult student={profile.id} name={profile.full_name} />
            <FormDialog label="Grant one more attempt" title={`One more English attempt for ${profile.full_name}`} variant="secondary">
              <ActionForm action={grantAttempt} hidden={{ student: profile.id, kind: "english" }} label="Grant attempt" variant="primary">
                <label className="small">Reason (the student sees this)
                  <input name="reason" required minLength={3} maxLength={300} placeholder="e.g. Was unwell during attempt 2" />
                </label>
              </ActionForm>
            </FormDialog>
          </div>
        </div>
        <h3 style={{ margin: 0 }}>English practice</h3>
        <p className="small muted" style={{ margin: 0 }}>{allowance(engAllow) ?? "–"}. Short sessions that dropped in the first 3 minutes don&apos;t count.</p>
        {english.length === 0 ? <p className="muted" style={{ margin: 0 }}>No English practice yet.</p> : (
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Date</th><th>Topic</th><th>Attempt</th><th>Result</th><th></th></tr></thead>
            <tbody>{english.map((s) => (
              <tr key={s.id}>
                <td className="small">{formatDate(s.started_at.slice(0, 10))}</td>
                <td className="small">{s.topic_title ?? "–"}</td>
                <td className="small">{s.attempt_no}</td>
                <td className="small">{englishState(s)}{s.state === "scored" && !s.verified && <span className="muted"> (unverified)</span>}</td>
                <td className="small">{s.state === "scored" ? <a href={`/interview/${s.id}`}>Report</a> : ""}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
        <h3 style={{ margin: 0 }}>Technical mock interviews</h3>
        <p className="small muted" style={{ margin: 0 }}>{allowance(techAllow) ?? "–"}.</p>
        {technical.length === 0 ? <p className="muted" style={{ margin: 0 }}>No technical interviews yet.</p> : (
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
            {technical.map((s) => (
              <li key={s.id}>{formatDate(s.started_at.slice(0, 10))}, attempt {s.attempt_no}: {s.percent != null ? `${s.percent}%` : "started, no result yet"}{s.notes && ` · ${s.notes}`}</li>
            ))}
          </ul>
        )}
        {(grants.data ?? []).length > 0 && (
          <>
            <h3 style={{ margin: 0 }}>Extra attempts granted</h3>
            <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
              {(grants.data ?? []).map((g) => {
                const by = one(g.granted_by as { full_name: string } | { full_name: string }[] | null);
                return <li key={g.id}>{g.extra} extra {g.kind} on {formatDate(g.created_at.slice(0, 10))}{by && ` by ${by.full_name}`}: “{g.reason}”</li>;
              })}
            </ul>
          </>
        )}
      </section>

      <FoldCard id="pstudent-assignments" title="Assignments" defaultOpen>
        {assignments.length === 0 ? <p className="muted" style={{ margin: 0 }}>No assignments yet.</p> : (
          <PagedTable head={<thead><tr><th>Assignment</th><th>Due</th><th>Status</th><th>Score</th></tr></thead>} rows={assignments.map((a) => {
              const l = submissionLabel(a.sub, a.dueAt, now);
              return (
                <tr key={a.id}>
                  <td>{a.title}</td>
                  <td className="small">{a.dueAt ? formatDate(a.dueAt.slice(0, 10)) : "–"}</td>
                  <td><span className={`chip ${l.tone}`}>{l.text}</span></td>
                  <td className="small">{a.sub?.grade != null && a.maxPoints ? `${a.sub.grade}/${a.maxPoints}` : "–"}</td>
                </tr>
              );
            })} />
        )}
      </FoldCard>

      <FoldCard id="pstudent-job-interviews" title="Job interviews" count={jobs.length} defaultOpen
        actions={me.role !== "teacher" ? <AddJobInterview fixedStudent={id} /> : undefined}>
        <InterviewLog rows={jobs} canEdit={me.role !== "teacher"} canConfirm={me.role !== "teacher"} fixedStudent={id} hideAdd />
      </FoldCard>
    </>
  );
}
