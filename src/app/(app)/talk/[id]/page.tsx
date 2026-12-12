import { SearchPicker } from "../../search-picker";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { ActionForm } from "../../action-form";
import { updateRequest } from "../actions";
import { TOPIC, STATUS, Thread, when, type RequestRow } from "../shared";

const ROLE_NAME: Record<string, string> = { teacher: "Teacher", ops: "Operations", super_admin: "Founder", placement: "Placement" };

export const metadata: Metadata = { title: "Request" };
export const instant = false;

export default async function StaffRequest({ params }: PageProps<"/talk/[id]">) {
  const me = await requireRole("ops", "super_admin", "teacher", "placement");
  const { id } = await params;
  const supabase = await createClient();
  const { data } = await supabase.from("support_request")
    .select("*, student:student_id(full_name, email)").eq("id", id).maybeSingle();
  if (!data) notFound();
  const r = data as RequestRow & { student: { full_name: string; email: string } | null };
  const isOps = me.role === "ops" || me.role === "super_admin";

  // Opening a new request marks it seen, so the student knows someone has looked.
  if (r.status === "sent") {
    await supabase.rpc("support_update", { p_request: r.id, p_status: "seen", p_assign: null, p_unassign: false });
    r.status = "seen";
  }

  const staff = isOps
    ? (await supabase.from("profile").select("id, full_name, role").in("role", ["teacher", "placement", "ops"]).eq("active", true).order("full_name").limit(200)).data ?? []
    : [];
  const enrol = isOps
    ? (await supabase.from("enrolment").select("batch:batch_id(name)").eq("student_id", r.student_id).eq("status", "active").maybeSingle()).data
    : null;
  const batch = enrol ? (Array.isArray(enrol.batch) ? enrol.batch[0] : enrol.batch) : null;

  return (
    <>
      <div>
        <p className="small muted"><Link href="/talk">← Talk to Us</Link></p>
        <h1>{r.subject}</h1>
        <p className="muted">
          {r.student?.full_name}{batch ? ` · ${batch.name}` : ""} · {TOPIC[r.topic]} · opened {when(r.created_at)}
          {r.mode === "call" && <strong> · asks for a call or meeting{r.preferred_time ? `, best time: ${r.preferred_time}` : ""}</strong>}
        </p>
        {r.flagged && (
          <p className="notice error" role="alert">
            This message suggests the student may be in distress. Contact them today. They were shown the Tele-MANAS helpline (14416).
          </p>
        )}
        {r.about_teacher_id && isOps && (
          <p className="notice info">This concern is about a teacher. It can&apos;t be assigned to them, and they can&apos;t see it.</p>
        )}
      </div>

      <section className="card" style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
        <div><div className="small muted">Status</div><span className={`chip ${STATUS[r.status].chip}`}>{STATUS[r.status].label}</span></div>
        {r.status !== "closed" ? (
          <ActionForm action={updateRequest} hidden={{ requestId: r.id, status: "closed" }} label="Close" pendingLabel="Closing…" confirm="Close this conversation?" />
        ) : (
          <ActionForm action={updateRequest} hidden={{ requestId: r.id, status: "seen" }} label="Reopen" pendingLabel="Reopening…" />
        )}
        {isOps && (
          <ActionForm action={updateRequest} hidden={{ requestId: r.id }} label="Assign" pendingLabel="Assigning…">
            <SearchPicker name="assign" label="Who should handle it? (leave empty for the TQC team)" placeholder="Type part of a name"
              defaultId={r.assigned_to ?? ""}
              options={staff.filter((s) => s.id !== r.about_teacher_id).map((s) => ({ id: s.id, label: s.full_name, detail: ROLE_NAME[s.role] ?? s.role }))} />
          </ActionForm>
        )}
      </section>

      <Thread request={r} meId={me.profileId} closedNote="Closed. Reopen it to reply." />
    </>
  );
}
