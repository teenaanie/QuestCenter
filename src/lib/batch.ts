import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Me } from "@/lib/session";
import type { Module } from "@/lib/data";
import { breaksFor, type BreakRow } from "@/lib/plans";
import { nextClass, type ClassSlot } from "@/lib/schedule";
import { reminderText, waLink } from "@/lib/whatsapp";

/**
 * Everything the batch home page and the student's "My batch" page show
 * (migration 0010). Every read runs as the signed-in person, so the database
 * decides what comes back.
 */

export type ResourceKind = "classroom" | "drive" | "video" | "other";
export type Resource = { id: string; kind: ResourceKind; title: string; url: string };
export type Announcement = { id: string; title: string; body: string | null; createdAt: string; postedBy: string | null };
export type BatchTeacher = { id: string; name: string; isLead: boolean };

export type BatchDetail = {
  id: string;
  name: string;
  partnerId: string;
  partnerName: string;
  startsOn: string;
  endsOn: string;
  plannedEndsOn: string;
  archived: boolean;
  isSample: boolean;
  programmeId: string;
  updatedAt: string;
  cadence: "weekly" | "monthly";
  programme: { code: string; title: string; hours: number; modules: Module[]; about: string | null; website: string | null };
  location: string | null;
  locationMapsLink: string | null;
  teachers: BatchTeacher[];
  slots: ClassSlot[];
  classroomUrl: string | null;
  onlineUrl: string | null;
  resources: Resource[];
  announcements: Announcement[];
  breaks: BreakRow[];
};

function one<T>(v: T | T[] | null | undefined): T | undefined {
  return Array.isArray(v) ? v[0] : (v ?? undefined);
}

export async function batchDetail(batchId: string): Promise<BatchDetail | null> {
  const supabase = await createClient();
  const { data: b } = await supabase
    .from("batch")
    .select("id, name, partner_id, programme_id, starts_on, ends_on, planned_ends_on, archived, is_sample, updated_at, plan_cadence, location, location_maps_link, online_url, partner:partner_id(name), programme:programme_id(code, title, hours, modules, about, website)")
    .eq("id", batchId)
    .maybeSingle();
  if (!b) return null;

  const [teachers, slots, resources, announcements] = await Promise.all([
    supabase.from("batch_teacher").select("is_lead, teacher:teacher_id(id, full_name)").eq("batch_id", b.id),
    supabase.from("batch_class_slot").select("weekday, start_time, end_time, online").eq("batch_id", b.id).order("weekday"),
    supabase.from("batch_resource").select("id, kind, title, url").eq("batch_id", b.id).eq("active", true).order("sort").limit(50),
    supabase.from("announcement").select("id, title, body, created_at, poster:posted_by(full_name)").eq("batch_id", b.id)
      .order("created_at", { ascending: false }).limit(10),
  ]);
  const programme = one(b.programme) as { code: string; title: string; hours: number; modules: Module[]; about: string | null; website: string | null } | undefined;
  const all = (resources.data ?? []) as Resource[];
  const breaks = await breaksFor({
    id: b.id, name: b.name, startsOn: b.starts_on, endsOn: b.ends_on, cadence: b.plan_cadence, partnerId: b.partner_id, programmeId: b.programme_id,
    programmeTitle: programme?.title ?? "", programmeCode: programme?.code ?? "", modules: programme?.modules ?? [],
  });

  return {
    id: b.id,
    name: b.name,
    isSample: !!b.is_sample,
    programmeId: b.programme_id,
    updatedAt: b.updated_at,
    partnerId: b.partner_id,
    partnerName: one(b.partner as { name: string } | { name: string }[] | null)?.name ?? "",
    startsOn: b.starts_on,
    endsOn: b.ends_on,
    plannedEndsOn: b.planned_ends_on ?? b.ends_on,
    archived: b.archived,
    cadence: b.plan_cadence,
    programme: {
      code: programme?.code ?? "", title: programme?.title ?? "", hours: programme?.hours ?? 0, modules: programme?.modules ?? [],
      about: programme?.about ?? null, website: programme?.website ?? null,
    },
    location: b.location ?? null,
    locationMapsLink: b.location_maps_link ?? null,
    teachers: (teachers.data ?? []).flatMap((r) => {
      const t = one(r.teacher as { id: string; full_name: string } | { id: string; full_name: string }[] | null);
      return t ? [{ id: t.id, name: t.full_name, isLead: r.is_lead }] : [];
    }).sort((x, y) => Number(y.isLead) - Number(x.isLead) || x.name.localeCompare(y.name)),
    slots: (slots.data ?? []) as ClassSlot[],
    classroomUrl: all.find((r) => r.kind === "classroom")?.url ?? null,
    onlineUrl: b.online_url ?? null,
    resources: all.filter((r) => r.kind !== "classroom"),
    announcements: (announcements.data ?? []).map((a) => ({
      id: a.id, title: a.title, body: a.body, createdAt: a.created_at,
      postedBy: one(a.poster as { full_name: string } | { full_name: string }[] | null)?.full_name ?? null,
    })),
    breaks,
  };
}

/**
 * May this person change the batch (content, announcements, students)? The
 * same rule as the database's app.can_edit_batch: ops and founders, the
 * batch's teachers, and an admin of the batch's partner. The database checks
 * again on every write, so this only decides which buttons to show.
 */
export async function canEditBatch(me: Me, batch: { partnerId: string; teachers: BatchTeacher[] }): Promise<boolean> {
  if (me.role === "ops" || me.role === "super_admin") return true;
  if (me.role === "teacher") return batch.teachers.some((t) => t.id === me.profileId);
  if (me.role === "partner" && me.partnerId === batch.partnerId) return (await partnerLevel(me)) === "admin";
  return false;
}

/** May this person assign teachers to the batch (founders, ops, the partner's admins)? */
export async function canManageBatch(me: Me, partnerId: string): Promise<boolean> {
  if (me.role === "ops" || me.role === "super_admin") return true;
  return me.role === "partner" && me.partnerId === partnerId && (await partnerLevel(me)) === "admin";
}

export async function partnerLevel(me: Me): Promise<"admin" | "viewer" | null> {
  if (me.role !== "partner") return null;
  const supabase = await createClient();
  const { data } = await supabase.from("profile").select("partner_level").eq("id", me.profileId).maybeSingle();
  return (data?.partner_level as "admin" | "viewer" | null) ?? null;
}

/**
 * Teachers who may teach this batch (same rule as app.teacher_available):
 * the partner's own teachers, TQC teachers linked to the partner, and for
 * TQC's own batches every TQC teacher.
 */
export async function availableTeachers(partnerId: string): Promise<{ id: string; name: string; kind: "partner" | "tqc" }[]> {
  const supabase = await createClient();
  const [tqc, own, links] = await Promise.all([
    supabase.from("partner_org").select("id").eq("kind", "tqc").limit(1).maybeSingle(),
    supabase.from("profile").select("id, full_name").eq("role", "teacher").eq("active", true).eq("partner_id", partnerId).order("full_name"),
    supabase.from("partner_teacher").select("teacher:teacher_id(id, full_name, active)").eq("partner_id", partnerId),
  ]);
  const isTqcBatch = tqc.data?.id === partnerId;
  const out = new Map<string, { id: string; name: string; kind: "partner" | "tqc" }>();
  for (const t of own.data ?? []) out.set(t.id, { id: t.id, name: t.full_name, kind: isTqcBatch ? "tqc" : "partner" });
  for (const r of links.data ?? []) {
    const t = one(r.teacher as { id: string; full_name: string; active: boolean } | { id: string; full_name: string; active: boolean }[] | null);
    if (t?.active) out.set(t.id, { id: t.id, name: t.full_name, kind: "tqc" });
  }
  if (isTqcBatch) {
    const { data } = await supabase.from("profile").select("id, full_name").eq("role", "teacher").eq("active", true).is("partner_id", null);
    for (const t of data ?? []) out.set(t.id, { id: t.id, name: t.full_name, kind: "tqc" });
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export const RESOURCE_ICON: Record<ResourceKind, string> = { classroom: "🎓", drive: "📁", video: "▶️", other: "🔗" };
export const RESOURCE_LABEL: Record<Exclude<ResourceKind, "classroom">, string> = { drive: "Slides or Drive folder", video: "Video", other: "Other link" };

/** A WhatsApp link with a class reminder for one student (with their phone) or, without a name, for the class group. */
export function reminderLink(b: BatchDetail, today: string, sender: string, to?: { firstName: string; phone: string | null }) {
  const n = nextClass(b.slots, b.breaks, today > b.startsOn ? today : b.startsOn, b.endsOn);
  const text = reminderText({
    firstName: to?.firstName ?? null, batchName: b.name, sender: sender.trim() || "Your teacher",
    next: n ? { date: n.date, start: n.slot.start_time, end: n.slot.end_time, online: n.slot.online } : null,
    onlineUrl: b.onlineUrl, classroomUrl: b.classroomUrl,
  });
  return waLink(to?.phone ?? null, text);
}
