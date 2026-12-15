import type { Metadata } from "next";
import { requireStudentView } from "@/lib/view-as";
import { createClient } from "@/lib/supabase/server";
import { formatDate, todayIST } from "@/lib/data";
import { batchDetail } from "@/lib/batch";
import { ageOn, DETAIL_COLUMNS, DetailsForm, type StudentDetail } from "../../student-details/details-form";
import { MyResume } from "../../resume";

export const metadata: Metadata = { title: "My details" };
export const instant = false;

/** The student's own details (PRD FR-PROF-1): studies, goals, device, contact. */
export default async function MyDetailsPage() {
  const me = await requireStudentView();
  const supabase = await createClient();
  const [{ data }, today, { data: place }] = await Promise.all([
    supabase.from("student_detail").select(DETAIL_COLUMNS).eq("profile_id", me.profileId).maybeSingle(),
    todayIST(),
    // The current batch, or the last completed one for alumni.
    supabase.from("enrolment").select("batch_id, status, ended_on").eq("student_id", me.profileId)
      .in("status", ["active", "completed"]).order("status").order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const batch = place ? await batchDetail(place.batch_id) : null;
  const d = data as StudentDetail | null;
  const age = ageOn(d?.date_of_birth ?? null, today);

  return (
    <>
      <div>
        <h1>My details</h1>
        <p className="muted" style={{ marginTop: 0 }}>
          {me.name} · {me.email}. Your teacher uses these to shape your learning plan and help you find the right job.
        </p>
      </div>
      {batch && (
        <section className="card stack" style={{ maxWidth: 640 }} aria-labelledby="your-batch">
          <h2 id="your-batch" style={{ margin: 0 }}>Your batch</h2>
          <dl className="facts">
            <div><dt>Batch</dt><dd>{batch.name}{place?.status === "completed" && <span className="chip ok" style={{ marginLeft: 8 }}>Completed</span>}</dd></div>
            <div><dt>Partner</dt><dd>{batch.partnerName}</dd></div>
            <div><dt>Programme</dt><dd>{batch.programme.title}{batch.programme.code && ` (${batch.programme.code})`}</dd></div>
            <div><dt>Dates</dt><dd>{formatDate(batch.startsOn)} to {formatDate(place?.status === "completed" && place.ended_on ? place.ended_on : batch.endsOn)}</dd></div>
            {batch.teachers.length > 0 && (
              <div><dt>Teacher{batch.teachers.length > 1 ? "s" : ""}</dt><dd>{batch.teachers.map((t) => t.name).join(", ")}</dd></div>
            )}
          </dl>
          <p className="small muted" style={{ margin: 0 }}>Your teacher or TQC changes these. If something is wrong, tell us through Talk to Us.</p>
        </section>
      )}
      {age !== null && age < 18 && (
        <section className="card stack" role="status">
          <p style={{ margin: 0 }}>
            <span className="chip warn">Under 18</span>{" "}
            {d?.parent_consent_on
              ? `Your parent's consent was recorded on ${formatDate(d.parent_consent_on)}.`
              : "A parent or guardian needs to agree to you using QuestConnect. Your teacher will record it."}
          </p>
        </section>
      )}
      <section className="card stack" style={{ maxWidth: 640 }}>
        <DetailsForm studentId={me.profileId} d={d} self />
      </section>
      <MyResume studentId={me.profileId} />
    </>
  );
}
