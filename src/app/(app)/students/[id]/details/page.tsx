import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { formatDate, todayIST } from "@/lib/data";
import { ActionForm } from "../../../action-form";
import { recordParentConsent } from "../../../student-details/actions";
import { ageOn, DETAIL_COLUMNS, DetailsForm, type StudentDetail } from "../../../student-details/details-form";

export const metadata: Metadata = { title: "Student details" };
export const instant = false;

const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v);

/**
 * A student's details, edited by their teachers, their partner, ops or a
 * founder. The database decides who may save; placement never reaches here.
 */
export default async function StudentDetailsPage({ params }: PageProps<"/students/[id]/details">) {
  await requireRole("teacher", "partner", "ops", "super_admin");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const supabase = await createClient();

  const { data: profile } = await supabase.from("profile").select("id, full_name, email").eq("id", id).eq("role", "student").maybeSingle();
  if (!profile) notFound();
  const [{ data }, { data: enrolment }, today] = await Promise.all([
    supabase.from("student_detail").select(DETAIL_COLUMNS).eq("profile_id", id).maybeSingle(),
    supabase.from("enrolment").select("batch:batch_id(id, name)").eq("student_id", id)
      .order("created_at", { ascending: false }).limit(1).maybeSingle(),
    todayIST(),
  ]);
  const d = data as StudentDetail | null;
  const batch = one(enrolment?.batch ?? null) as { id: string; name: string } | null;
  const age = ageOn(d?.date_of_birth ?? null, today);

  return (
    <>
      <div>
        <p className="small" style={{ margin: 0 }}>
          {batch ? <a href={`/batch/${batch.id}/people`}>← {batch.name}: students</a> : <a href="/students">← Students</a>}
        </p>
        <h1>{profile.full_name}</h1>
        <p className="muted" style={{ marginTop: 0 }}><a href={`mailto:${profile.email}`}>{profile.email}</a></p>
      </div>

      {age !== null && age < 18 && (
        <section className="card stack">
          <h2 style={{ margin: 0 }}>Parent consent</h2>
          <p style={{ margin: 0 }}>
            <span className="chip warn">Under 18: parent consent needed</span>{" "}
            {d?.parent_consent_on ? `Recorded on ${formatDate(d.parent_consent_on)}.` : "Not recorded yet."}
          </p>
          <ActionForm action={recordParentConsent} hidden={{ student: id }} label={d?.parent_consent_on ? "Update" : "Record consent"}>
            <label className="small" style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input type="checkbox" name="recorded" defaultChecked={!!d?.parent_consent_on} />
              A parent or guardian has agreed to {profile.full_name} using Mera Safar
            </label>
          </ActionForm>
        </section>
      )}

      <section className="card stack" style={{ maxWidth: 640 }}>
        <DetailsForm studentId={id} d={d} self={false} />
      </section>
    </>
  );
}
