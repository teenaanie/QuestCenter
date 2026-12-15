import type { Metadata } from "next";
import { SampleTag } from "../../sample-tag";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole, HOME } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { todayIST } from "@/lib/data";
import { batchDetail, canEditBatch, canManageBatch, reminderLink } from "@/lib/batch";
import { ClassroomModules } from "./classroom-modules";
import { getBatch, loadPlan } from "@/lib/plans";
import { nextClassDates } from "@/lib/schedule";
import { ActionForm } from "../../action-form";
import { FormDialog } from "../../form-dialog";
import { FoldCard } from "../../fold-card";
import { BatchFields } from "../../admin/partners/partner-page";
import { saveBatch } from "../../admin/partners/actions";
import { removeProgramme } from "./actions";
import { Announcements, ClassroomButton, ContentList, OnlineClassButton, OnlineLinkDialog, ProgrammeAbout, ScheduleFacts, WhatsAppButton } from "./batch-parts";

export const metadata: Metadata = { title: "Batch" };
export const instant = false;

export default async function BatchHome({ params }: PageProps<"/batch/[id]">) {
  const me = await requireRole("teacher", "ops", "super_admin", "partner", "placement");
  const { id } = await params;
  const b = await batchDetail(id);
  if (!b) notFound();

  const supabase = await createClient();
  const [canEdit, canManage, today, info, students, pending, programmes] = await Promise.all([
    canEditBatch(me, b),
    canManageBatch(me, b.partnerId),
    todayIST(),
    getBatch(b.id),
    supabase.from("enrolment").select("id", { count: "exact", head: true }).eq("batch_id", b.id).eq("status", "active"),
    supabase.from("enrolment").select("id", { count: "exact", head: true }).eq("batch_id", b.id).eq("status", "pending"),
    supabase.from("programme").select("id, code, title").order("code"),
  ]);
  const isStaffMe = me.role === "ops" || me.role === "super_admin";
  const plan = info ? await loadPlan(info, { which: "approved" }) : null;
  const currentUnit = plan?.units.find((u) => u.state === "current" || u.state === "overdue" || u.state === "in_progress");
  const nextDates = nextClassDates(b.slots, b.breaks, today > b.startsOn ? today : b.startsOn, 3, b.endsOn);
  const back = me.role === "partner" ? "/partner" : HOME[me.role];

  // Partner admins take attendance and manage students; the plan, assignment,
  // feedback and interview pages are for teachers and TQC.
  const all: { href: string; label: string; primary?: boolean }[] = canEdit
    ? [
        { href: `/batch/${b.id}/attendance`, label: "Take attendance", primary: true },
        { href: `/batch/${b.id}/people`, label: canManage ? "Students and teachers" : "Students" },
        { href: `/batch/${b.id}/assignments`, label: "Assignments" },
        { href: `/batch/${b.id}/plan`, label: "Learning plan and breaks" },
        { href: `/batch/${b.id}/feedback`, label: "Feedback" },
        { href: `/batch/${b.id}/interviews`, label: "Interviews" },
        ...(canEdit ? [{ href: `/batch/${b.id}/classroom`, label: "Google Classroom sync" }] : []),
      ]
    : [];
  const actions = me.role === "partner" ? all.filter((a) => /attendance|people/.test(a.href) || (canEdit && /classroom/.test(a.href))) : all;

  return (
    <>
      <div className="stack" style={{ gap: 8 }}>
        <p className="small muted" style={{ margin: 0 }}><Link href={back}>← Back</Link></p>
        <h1 style={{ margin: 0 }}>{b.name}<SampleTag on={b.isSample} /></h1>
        <p className="muted" style={{ margin: 0 }}>
          {b.partnerName} · {b.programme.title} · {students.count ?? 0} student{students.count === 1 ? "" : "s"}
          {b.archived && <span className="chip warn" style={{ marginLeft: 8 }}>Archived</span>}
        </p>
        {canManage && (
          <div>
            <FormDialog label="Edit batch details" title={`Edit ${b.name}`} variant="secondary" small>
              <ActionForm action={saveBatch} hidden={{ batch: b.id, partner: b.partnerId, seen_at: b.updatedAt }} label="Save batch">
                <BatchFields programmes={programmes.data ?? []} v={{
                  name: b.name, programme_ids: b.programmeIds, starts_on: b.startsOn, planned_ends_on: b.plannedEndsOn, plan_cadence: b.cadence,
                  classroom: b.classroomUrl ?? "", slots: b.slots, location: b.location, location_maps_link: b.locationMapsLink, online_url: b.onlineUrl,
                }} />
              </ActionForm>
            </FormDialog>
          </div>
        )}
      </div>

      {canEdit && (pending.count ?? 0) > 0 && (
        <p className="notice info" role="status" style={{ margin: 0 }}>
          {pending.count} student{pending.count === 1 ? " has" : "s have"} asked to join with the join link.{" "}
          <Link href={`/batch/${b.id}/people`}>Review join requests</Link>
        </p>
      )}

      <section className="card stack">
        <ScheduleFacts b={b} nextDates={nextDates} />
        {(b.classroomUrl || b.onlineUrl) && (
          <p style={{ margin: 0, display: "flex", gap: 8, flexWrap: "wrap" }}>
            <OnlineClassButton url={b.onlineUrl} />
            <ClassroomButton url={b.classroomUrl} />
          </p>
        )}
        {!b.classroomUrl && (
          <p className="small muted" style={{ margin: 0 }}>
            No Google Classroom link yet.{canManage && " Add it with Edit batch details at the top of this page."}
          </p>
        )}
        {canEdit && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <OnlineLinkDialog b={b} />
            <WhatsAppButton href={reminderLink(b, today, me.name)} label="WhatsApp reminder for the class group" />
            <span className="small muted">Opens WhatsApp with the class time and links filled in; choose the group and press send. Each student&apos;s own reminder is on the Students page.</span>
          </div>
        )}
        {actions.length > 0 && (
          <nav aria-label="Batch actions" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {actions.map((a) => (
              <Link key={a.href} className={`btn ${a.primary ? "primary" : "secondary"}`} href={a.href}>{a.label}</Link>
            ))}
          </nav>
        )}
      </section>

      <FoldCard id="batch-programme" defaultOpen title={b.programmes.length > 1 ? "Programmes" : "Programme"}
        count={b.programmes.length > 1 ? b.programmes.length : undefined}
        actions={isStaffMe && b.programmes.length === 1 ? <Link className="small" href={`/programmes#programme-${b.programme.code}`}>Edit programme and modules ↗</Link> : undefined}>
        <p className="small muted" style={{ margin: 0 }}>
          {b.programmes.length > 1 ? `${b.programme.title} · about ${b.programme.hours} hours in all` : `${b.programme.code} · ${b.programme.title} · about ${b.programme.hours} hours`}
          {currentUnit && <> · this {plan?.cadence === "weekly" ? "week" : "month"}: <strong>{currentUnit.title}</strong></>}
        </p>
        {b.programmes.map((p) => (
          <div key={p.id} className="stack" style={{ gap: 6 }}>
            {b.programmes.length > 1 && (
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, flexWrap: "wrap", borderTop: "1px solid var(--line)", paddingTop: 8 }}>
                <h3 style={{ margin: 0 }}>{p.code} · {p.title} <span className="muted small">· about {p.hours} hours</span></h3>
                <span style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  {isStaffMe && <Link className="small" href={`/programmes#programme-${p.code}`}>Edit programme and modules ↗</Link>}
                  {canManage && (
                    <FormDialog label="Remove from this batch" title={`Remove ${p.code} from ${b.name}?`} variant="secondary" small>
                      <p style={{ margin: 0 }}>Its modules leave this batch&apos;s plan and the tutor stops using its material for these students. The programme itself isn&apos;t changed, and you can add it back under Edit batch details.</p>
                      <ActionForm action={removeProgramme} hidden={{ batch: b.id, programme: p.id }} label="Remove programme" />
                    </FormDialog>
                  )}
                </span>
              </div>
            )}
            <ProgrammeAbout p={p} />
        {p.modules.length === 0 ? (
          <p className="muted small" style={{ margin: 0 }}>No modules listed for this programme yet.</p>
        ) : (
          <ol className="stack" style={{ paddingLeft: 20, margin: 0, gap: 6 }}>
            {p.modules.map((m) => {
              const now = currentUnit?.moduleTitle === m.title;
              return (
                <li key={m.title} aria-current={now ? "step" : undefined}
                  style={now ? { background: "var(--mint-100)", borderRadius: 6, padding: "4px 8px" } : undefined}>
                  <strong>{m.title}</strong> <span className="muted small">· about {m.hours} hours</span>
                  {now && <span className="chip ok" style={{ marginLeft: 6 }}>Now</span>}
                  {m.topics?.length > 0 && <div className="small muted">{m.topics.join(" · ")}</div>}
                </li>
              );
            })}
          </ol>
        )}
          </div>
        ))}
      </FoldCard>

      <ClassroomModules batchId={b.id} />
      <ContentList b={b} editable={canEdit} />
      <Announcements b={b} canPost={canEdit} />
    </>
  );
}
