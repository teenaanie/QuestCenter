import { FormDialog } from "../../../form-dialog";
import { FoldCard } from "../../../fold-card";
import { PagedTable } from "../../../paged";
import { ListSearch } from "../../../list-search";
import { matches, searchText } from "@/lib/list-params";
import { UploadDialog } from "../../../upload-dialog";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { visibleStudents } from "@/lib/data";
import { getBatch } from "@/lib/plans";
import { availableTeachers, batchDetail, canEditBatch, canManageBatch, reminderLink } from "@/lib/batch";
import { todayIST } from "@/lib/data";
import { WhatsAppButton } from "../batch-parts";
import { ActionForm } from "../../../action-form";
import { setBatchTeacher } from "../actions";
import { SearchPicker } from "../../../search-picker";
import { addStudentToBatch, decideJoin, endStudentPlace, setJoinLink } from "./actions";
import { ReadyToggle } from "../../../placement/ready-toggle";
import { JoinQr } from "./join-qr";
import { resumesFor, ResumeLink } from "../../../resume";

export const metadata: Metadata = { title: "Students and teachers" };
export const instant = false;

export default async function BatchPeoplePage({ params, searchParams }: PageProps<"/batch/[id]/people">) {
  const me = await requireRole("teacher", "ops", "super_admin", "partner");
  const { id } = await params;
  const q = searchText(await searchParams);
  const batch = await getBatch(id);
  if (!batch) notFound();
  const supabase = await createClient();
  const [students, assigned, logins, canManage, pending, join] = await Promise.all([
    visibleStudents({ batchId: batch.id }),
    supabase.from("batch_teacher").select("is_lead, teacher:teacher_id(id, full_name, email)").eq("batch_id", batch.id),
    supabase.from("profile").select("id, auth_user_id").eq("role", "student").not("auth_user_id", "is", null).limit(1000),
    canManageBatch(me, batch.partnerId),
    supabase.from("enrolment").select("id, created_at, student:student_id(full_name, email)").eq("batch_id", batch.id).eq("status", "pending").limit(200),
    supabase.from("batch_join").select("code, active").eq("batch_id", batch.id).maybeSingle(),
  ]);
  const signedIn = new Set((logins.data ?? []).map((p) => p.id));
  const resumes = await resumesFor(students.map((s) => s.studentId));
  // WhatsApp reminders: the class time and links, and each student's phone where we have it.
  const [detail, today, phones] = await Promise.all([
    batchDetail(batch.id),
    todayIST(),
    supabase.from("student_detail").select("profile_id, phone").in("profile_id", students.map((s) => s.studentId).slice(0, 500)),
  ]);
  const phoneOf = new Map((phones.data ?? []).map((r) => [r.profile_id as string, r.phone as string | null]));
  const teachers = (assigned.data ?? []).flatMap((r) => {
    const t = (Array.isArray(r.teacher) ? r.teacher[0] : r.teacher) as { id: string; full_name: string; email: string } | null;
    return t ? [{ ...t, isLead: r.is_lead as boolean }] : [];
  }).sort((a, b) => Number(b.isLead) - Number(a.isLead) || a.full_name.localeCompare(b.full_name));
  const canEdit = await canEditBatch(me, { partnerId: batch.partnerId, teachers: teachers.map((t) => ({ id: t.id, name: t.full_name, isLead: t.isLead })) });
  const assignedIds = new Set(teachers.map((t) => t.id));
  // Teachers of this batch and founders mark placement readiness (the database checks again).
  const canMarkReady = me.role === "super_admin" || (me.role === "teacher" && assignedIds.has(me.profileId));
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "";
  const joinUrl = join.data ? `${site}/join/${join.data.code}` : null;
  const choices = canManage ? (await availableTeachers(batch.partnerId)).filter((t) => !assignedIds.has(t.id)) : [];

  return (
    <>
      <div>
        <p className="small muted"><Link href={`/batch/${batch.id}`}>← Back to the batch</Link></p>
        <h1>Students and teachers</h1>
        <p className="muted">{batch.name} · {batch.programmeTitle}. A student added here can sign in with Google or an email link using that email.</p>
      </div>

      <FoldCard id="people-teachers" defaultOpen title="Teachers" count={teachers.length} actions={<>
          {canManage && (
            <FormDialog label="+ Assign teacher" title="Assign a teacher to this batch">
          {choices.length ? (
            <ActionForm action={setBatchTeacher} hidden={{ batch: batch.id, on: "1" }} label="Assign teacher">
              <SearchPicker name="teacher" label="Teacher" required placeholder="Type part of the teacher's name"
                options={choices.map((t) => ({ id: t.id, label: t.name, detail: t.kind === "tqc" ? "TQC teacher" : "partner teacher" }))} />
              <label className="small"><input type="checkbox" name="lead" value="1" /> Make them the lead teacher</label>
              <span className="small muted">Only the partner&apos;s own teachers and TQC teachers linked to this partner are listed.</span>
            </ActionForm>
          ) : (
            <p className="small muted" style={{ margin: 0 }}>
              No other teachers are available to this partner. Add a partner teacher, or link a TQC teacher to the partner, first.
            </p>
          )}
            </FormDialog>
          )}
        </>}>
        {teachers.length ? (
          <ul className="stack" style={{ margin: 0, paddingLeft: 18, gap: 6 }}>
            {teachers.map((t) => (
              <li key={t.id}>
                {t.full_name} <span className="small muted">{t.email}</span>
                {t.isLead && <span className="chip ok" style={{ marginLeft: 6 }}>Lead</span>}
                {canManage && (
                  <span style={{ display: "inline-flex", gap: 6, marginLeft: 8, verticalAlign: "middle" }}>
                    {!t.isLead && (
                      <ActionForm action={setBatchTeacher} hidden={{ batch: batch.id, teacher: t.id, on: "1", lead: "1" }} label="Make lead" />
                    )}
                    <ActionForm action={setBatchTeacher} hidden={{ batch: batch.id, teacher: t.id, on: "0" }} label="Remove"
                      confirm={`Remove ${t.full_name} from this batch?`} />
                  </span>
                )}
              </li>
            ))}
          </ul>
        ) : <p className="notice info" style={{ margin: 0 }}>No teacher yet.</p>}
      </FoldCard>

      {canEdit && (
        <FoldCard id="people-join" title="Join link and requests" count={(pending.data ?? []).length || undefined} defaultOpen={(pending.data ?? []).length > 0}>
          <p className="small muted" style={{ margin: 0 }}>Share this link or QR code with students. They sign in, fill in their details, and appear below for you to approve.</p>
          {joinUrl && join.data?.active ? (
            <>
              <p style={{ margin: 0 }}><code>{joinUrl}</code></p>
              <JoinQr url={joinUrl} />
              <div className="row" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <ActionForm action={setJoinLink} hidden={{ batch: batch.id, active: "0" }} label="Switch the link off" />
                <ActionForm action={setJoinLink} hidden={{ batch: batch.id, active: "1", fresh: "1" }} label="Make a new link"
                  confirm="Make a new link? The old link and QR code stop working." />
              </div>
            </>
          ) : (
            <ActionForm action={setJoinLink} hidden={{ batch: batch.id, active: "1" }} label={join.data ? "Switch the link on" : "Make a join link"} variant="primary" />
          )}
          {(pending.data ?? []).length > 0 && (
            <>
              <h3 style={{ margin: "8px 0 0" }}>Waiting for approval ({pending.data!.length})</h3>
              <ul style={{ margin: 0, paddingLeft: 18 }} className="stack">
                {pending.data!.map((r) => {
                  const st = (Array.isArray(r.student) ? r.student[0] : r.student) as { full_name: string; email: string } | null;
                  return (
                    <li key={r.id}>
                      <strong>{st?.full_name}</strong> <span className="small muted">{st?.email}</span>
                      <div style={{ display: "flex", gap: 8 }}>
                        <ActionForm action={decideJoin} hidden={{ enrolment: r.id, batch: batch.id, approve: "1" }} label="Approve" variant="primary" />
                        <ActionForm action={decideJoin} hidden={{ enrolment: r.id, batch: batch.id, approve: "0" }} label="Decline"
                          confirm={`Decline ${st?.full_name ?? "this request"}?`} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </FoldCard>
      )}

      <FoldCard id="people-students" defaultOpen title="Students" count={students.length} actions={<>
          <a className="btn secondary small-btn" href={`/batch/${batch.id}/people/export`} download>Download CSV</a>
          {canEdit && <UploadDialog kind="student" context={batch.id} title={`Upload a list of students for ${batch.name}`} />}
          {canEdit && (
            <FormDialog label="+ Add student" title="Add a student">
<ActionForm action={addStudentToBatch} hidden={{ batch: batch.id }} label="Add student" variant="primary">
            <label>Name <input name="name" required maxLength={120} /></label>
            <label>Email (the one they&apos;ll sign in with) <input type="email" name="email" required maxLength={254} /></label>
            <label>Degree (optional) <input name="degree" maxLength={60} placeholder="e.g. BCom" /></label>
            <label>Year (optional) <input name="year" maxLength={20} placeholder="e.g. Final year" /></label>
            <label>English level (optional) <select name="english_level" defaultValue="">
              <option value="">Not assessed yet</option>
              {["A1", "A2", "B1", "B2", "C1"].map((l) => <option key={l} value={l}>{l}</option>)}
            </select></label>
            {(me.role === "ops" || me.role === "super_admin") && (
              <label className="small"><input type="checkbox" name="move" /> If they&apos;re already in another batch, move them here</label>
            )}
          </ActionForm>
            </FormDialog>
          )}
        </>}>
        {students.length > 8 && <ListSearch value={q} label="Search students" placeholder="Type part of a name or email" />}
        <PagedTable size={20} head={<thead><tr><th>Name</th><th>Email</th><th>Background</th><th>Signed in</th><th>Resume</th><th>Placement</th><th>Remind</th><th></th></tr></thead>} rows={students.filter((s) => matches(q, s.name, s.email)).map((s) => (
                <tr key={s.enrolmentId}>
                  <td>{canEdit ? <a href={`/students/${s.studentId}/details`}>{s.name}</a> : s.name}</td>
                  <td className="small">{s.email}</td>
                  <td className="small">{[s.background.degree, s.background.year, s.background.english_level && `English ${s.background.english_level}`].filter(Boolean).join(" · ") || <span className="muted">–</span>}</td>
                  <td className="small">{signedIn.has(s.studentId) ? "Yes" : <span className="muted">Not yet</span>}</td>
                  <td className="small"><ResumeLink studentId={s.studentId} has={resumes.has(s.studentId)} /></td>
                  <td>
                    {s.placementReady && <span className="chip ok">Ready</span>}
                    {canMarkReady && <ReadyToggle enrolmentId={s.enrolmentId} ready={s.placementReady} name={s.name} batchId={batch.id} />}
                  </td>
                  <td>
                    {canEdit && detail && (
                      <WhatsAppButton small href={reminderLink(detail, today, me.name, { firstName: s.name.split(" ")[0], phone: phoneOf.get(s.studentId) ?? null })}
                        label={phoneOf.get(s.studentId) ? `WhatsApp a class reminder to ${s.name}` : `WhatsApp a class reminder to ${s.name} (no phone saved: you choose the chat)`} />
                    )}
                  </td>
                  <td>
                    {canEdit && <FormDialog label="More" title={`${s.name}: finish or remove`} variant="secondary" small>
                      <div className="stack" style={{ gap: 12 }}>
                        <ActionForm action={endStudentPlace} hidden={{ enrolment: s.enrolmentId, batch: batch.id, status: "completed" }} label="Mark course completed">
                          <label className="small">Note <input name="reason" required minLength={3} maxLength={300} defaultValue="Finished the course" /></label>
                        </ActionForm>
                        <ActionForm action={endStudentPlace} hidden={{ enrolment: s.enrolmentId, batch: batch.id, status: "dropped" }} label="Remove from batch"
                          confirm={`Remove ${s.name} from ${batch.name}? Their records are kept.`}>
                          <label className="small">Reason <input name="reason" required minLength={3} maxLength={300} placeholder="e.g. Moved away, stopped attending" /></label>
                        </ActionForm>
                      </div>
                    </FormDialog>}
                  </td>
                </tr>
              ))} />
        {students.length === 0 && <p className="muted" style={{ margin: 0 }}>No students yet.</p>}
      </FoldCard>

    </>
  );
}
