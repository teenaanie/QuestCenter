import type { Metadata } from "next";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { formatDate, todayIST } from "@/lib/data";
import { ageOn, DETAIL_COLUMNS, DetailsForm, type StudentDetail } from "../../student-details/details-form";

export const metadata: Metadata = { title: "My details" };
export const instant = false;

/** The student's own details (PRD FR-PROF-1): studies, goals, device, contact. */
export default async function MyDetailsPage() {
  const me = await requireRole("student");
  const supabase = await createClient();
  const [{ data }, today] = await Promise.all([
    supabase.from("student_detail").select(DETAIL_COLUMNS).eq("profile_id", me.profileId).maybeSingle(),
    todayIST(),
  ]);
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
      {age !== null && age < 18 && (
        <section className="card stack" role="status">
          <p style={{ margin: 0 }}>
            <span className="chip warn">Under 18</span>{" "}
            {d?.parent_consent_on
              ? `Your parent's consent was recorded on ${formatDate(d.parent_consent_on)}.`
              : "A parent or guardian needs to agree to you using Mera Safar. Your teacher will record it."}
          </p>
        </section>
      )}
      <section className="card stack" style={{ maxWidth: 640 }}>
        <DetailsForm studentId={me.profileId} d={d} self />
      </section>
    </>
  );
}
