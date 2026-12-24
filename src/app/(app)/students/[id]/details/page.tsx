import { Fragment } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/lib/session";
import { startViewAs } from "../../../view-as-actions";
import { ResumeCard } from "../../../resume";
import { InterviewAttempts } from "../../../interview-attempts";
import { FoldCard } from "../../../fold-card";
import { myPartnerLevel } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { formatDate, todayIST, nowMs } from "@/lib/data";
import { myAssignments } from "@/lib/tracking";
import { StudentAssignmentsCard } from "../../../student-details/assignments-card";
import { StudentWhatsAppCard } from "../../../student-details/whatsapp-card";
import { ActionForm } from "../../../action-form";
import { recordParentConsent, updateStudentIdentity } from "../../../student-details/actions";
import { ageOn, DETAIL_COLUMNS, DetailsForm, type StudentDetail } from "../../../student-details/details-form";

export const metadata: Metadata = { title: "Student details" };
export const instant = false;

const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v);

/**
 * A student's details, edited by their teachers, their partner, ops or a
 * founder. The database decides who may save; placement never reaches here.
 */
export default async function StudentDetailsPage({ params }: PageProps<"/students/[id]/details">) {
  const me = await requireRole("teacher", "partner", "ops", "super_admin");
  // A partner viewer sees the details but cannot change them.
  const readOnly = me.role === "partner" && (await myPartnerLevel(me.profileId)) !== "admin";
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const supabase = await createClient();

  const { data: profile } = await supabase.from("profile").select("id, full_name, email, auth_user_id, updated_at").eq("id", id).eq("role", "student").maybeSingle();
  if (!profile) notFound();
  const [{ data }, { data: enrolment }, today] = await Promise.all([
    supabase.from("student_detail").select(DETAIL_COLUMNS).eq("profile_id", id).maybeSingle(),
    supabase.from("enrolment").select("batch:batch_id(id, name)").eq("student_id", id)
      .order("created_at", { ascending: false }).limit(1).maybeSingle(),
    todayIST(),
  ]);
  const d = data as StudentDetail | null;
  const batch = one(enrolment?.batch ?? null) as { id: string; name: string } | null;
  const [assignments, now] = await Promise.all([batch ? myAssignments(batch.id, id) : Promise.resolve([]), nowMs()]);
  const age = ageOn(d?.date_of_birth ?? null, today);

  return (
    <>
      <div>
        <p className="small" style={{ margin: 0 }}>
          {batch ? <a href={`/batch/${batch.id}/people`}>← {batch.name}: students</a> : <a href="/students">← Students</a>}
        </p>
        <h1>{profile.full_name}</h1>
        {me.role === "super_admin" && (
          <form action={startViewAs} style={{ margin: "4px 0 0" }}>
            <input type="hidden" name="student" value={profile.id} />
            <button type="submit" className="btn secondary">View as this student</button>
            <span className="small muted" style={{ marginLeft: 8 }}>See their pages exactly as they do, read-only. Founders only; each visit is recorded.</span>
          </form>
        )}
        <p className="muted" style={{ marginTop: 0 }}><a href={`mailto:${profile.email}`}>{profile.email}</a></p>
      </div>
      {!readOnly && <StudentWhatsAppCard studentId={profile.id} studentName={profile.full_name} batch={batch} sender={me.name} today={today} />}
      {batch && <StudentAssignmentsCard rows={assignments} now={now} batchName={batch.name} />}
      <ResumeCard studentId={profile.id} />
      {me.role !== "partner" && <InterviewAttempts studentId={profile.id} name={profile.full_name} canGrant />}

      {!readOnly && (
        <FoldCard id="student-name-email" title="Name and email">
          <ActionForm action={updateStudentIdentity} hidden={{ student: id, seen_at: profile.updated_at }} label="Save name and email" pendingLabel="Saving…">
            <div className="row" style={{ flexWrap: "wrap", gap: 12 }}>
              <label>Full name
                <input name="name" defaultValue={profile.full_name} required maxLength={120} autoComplete="off" />
              </label>
              <label>Email
                <input name="email" type="email" defaultValue={profile.email} required maxLength={254} autoComplete="off" />
              </label>
            </div>
            <p className="small muted" style={{ margin: 0 }}>
              {profile.auth_user_id
                ? me.role === "ops" || me.role === "super_admin"
                  ? `${profile.full_name} has already signed in. Changing the email changes the account they sign in with.`
                  : `${profile.full_name} has already signed in, so only TQC can change their email. You can still fix the name.`
                : "They haven't signed in yet, so you can fix a mistyped email. They'll sign in with the new one."}
            </p>
          </ActionForm>
        </FoldCard>
      )}

      {age !== null && age < 18 && (
        <section className="card stack">
          <h2 style={{ margin: 0 }}>Parent consent</h2>
          <p style={{ margin: 0 }}>
            <span className="chip warn">Under 18: parent consent needed</span>{" "}
            {d?.parent_consent_on ? `Recorded on ${formatDate(d.parent_consent_on)}.` : "Not recorded yet."}
          </p>
          {!readOnly && <ActionForm action={recordParentConsent} hidden={{ student: id }} label={d?.parent_consent_on ? "Update" : "Record consent"}>
            <label className="small" style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input type="checkbox" name="recorded" defaultChecked={!!d?.parent_consent_on} />
              A parent or guardian has agreed to {profile.full_name} using QuestConnect
            </label>
          </ActionForm>}
        </section>
      )}

      <FoldCard id="student-details" defaultOpen title="Background and contact details">
        {readOnly ? <ReadOnlyDetails d={d} /> : <DetailsForm studentId={id} d={d} self={false} />}
      </FoldCard>
    </>
  );
}

const SHOWN: [keyof StudentDetail, string][] = [
  ["degree", "Degree"], ["stream", "Stream"], ["year_of_study", "Year"], ["college", "College"], ["english_level", "English (self-rated)"],
  ["prior_skills", "Skills"], ["goals", "Goals"], ["device", "Device"], ["connectivity", "Internet"],
  ["phone", "Mobile"], ["city", "City"], ["state", "State"],
];

/** For partner viewers: what's recorded, with no way to change it. */
function ReadOnlyDetails({ d }: { d: StudentDetail | null }) {
  const rows = SHOWN.filter(([k]) => d?.[k]);
  if (!rows.length) return <p className="muted" style={{ margin: 0 }}>No details recorded yet. View only.</p>;
  return (
    <>
      <p className="small muted" style={{ margin: 0 }}>View only.</p>
      <dl className="small" style={{ margin: 0, display: "grid", gridTemplateColumns: "max-content 1fr", gap: "4px 12px" }}>
        {rows.map(([k, label]) => <Fragment key={k}><dt className="muted">{label}</dt><dd style={{ margin: 0 }}>{String(d![k]).replace(/_/g, " ")}</dd></Fragment>)}
      </dl>
    </>
  );
}
