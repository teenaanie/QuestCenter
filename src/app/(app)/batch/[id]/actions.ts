"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { say, first, type Result } from "@/lib/forms";

const httpsUrl = z.string().trim().max(500, "Keep the link under 500 characters.")
  .refine((v) => /^https:\/\/\S{4,}$/.test(v), "Links must start with https://");

const Resource = z.object({
  batch: z.uuid(),
  resource: z.uuid().optional().or(z.literal("").transform(() => undefined)),
  kind: z.enum(["drive", "video", "other"]),
  title: z.string().trim().min(1, "Give the link a title.").max(120),
  url: httpsUrl,
});

function done(batch: string) {
  revalidatePath(`/batch/${batch}`);
  revalidatePath("/student/batch");
  revalidatePath("/student");
}

export async function saveResource(_: Result | null, form: FormData): Promise<Result> {
  await requireRole("teacher", "ops", "super_admin", "partner");
  const p = Resource.safeParse(Object.fromEntries(form));
  if (!p.success) return first(p.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_batch_resource", {
    p_resource: p.data.resource ?? null, p_batch: p.data.batch, p_kind: p.data.kind, p_title: p.data.title, p_url: p.data.url,
  } as never);
  const r = say(error, "The link couldn't be saved.");
  if (!r.ok) return r;
  done(p.data.batch);
  return { ok: true, message: p.data.resource ? "Link updated." : "Link added." };
}

export async function removeResource(_: Result | null, form: FormData): Promise<Result> {
  await requireRole("teacher", "ops", "super_admin", "partner");
  const p = z.object({ batch: z.uuid(), resource: z.uuid() }).safeParse(Object.fromEntries(form));
  if (!p.success) return { ok: false, message: "Unknown link." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_batch_resource", { p_resource: p.data.resource });
  const r = say(error, "The link couldn't be removed.");
  if (!r.ok) return r;
  done(p.data.batch);
  return { ok: true, message: "Link removed." };
}

const Announcement = z.object({
  batch: z.uuid(),
  title: z.string().trim().min(3, "Give the announcement a title of at least 3 characters.").max(120),
  body: z.string().trim().max(600, "Keep the message under 600 characters.").optional(),
});

export async function postAnnouncement(_: Result | null, form: FormData): Promise<Result> {
  await requireRole("teacher", "ops", "super_admin", "partner");
  const p = Announcement.safeParse(Object.fromEntries(form));
  if (!p.success) return first(p.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("post_announcement", { p_batch: p.data.batch, p_title: p.data.title, p_body: p.data.body ?? "" });
  const r = say(error, "The announcement couldn't be posted.");
  if (!r.ok) return r;
  done(p.data.batch);
  return { ok: true, message: "Posted. Every student in the batch gets an alert." };
}

/** Assign, remove or make lead. Founders, ops and the partner's admins. */
export async function setBatchTeacher(_: Result | null, form: FormData): Promise<Result> {
  await requireRole("ops", "super_admin", "partner");
  const p = z.object({
    batch: z.uuid(), teacher: z.uuid("Choose a teacher."), on: z.enum(["1", "0"]), lead: z.enum(["1", "0"]).optional(),
  }).safeParse(Object.fromEntries(form));
  if (!p.success) return first(p.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_batch_teacher", {
    p_batch: p.data.batch, p_teacher: p.data.teacher, p_on: p.data.on === "1", p_lead: p.data.lead === "1",
  } as never);
  const r = say(error, "That couldn't be saved.");
  if (!r.ok) return r;
  revalidatePath(`/batch/${p.data.batch}/people`);
  done(p.data.batch);
  return { ok: true, message: p.data.on === "0" ? "Teacher removed from this batch." : p.data.lead === "1" ? "Lead teacher set." : "Teacher assigned." };
}

/** The batch's online class link (usually Google Meet). Teachers, partner admins, ops and founders. */
export async function setOnlineLink(_: Result | null, form: FormData): Promise<Result> {
  await requireRole("teacher", "ops", "super_admin", "partner");
  const p = z.object({
    batch: z.uuid(),
    online_url: z.string().trim().max(300, "Keep the link under 300 characters.")
      .refine((v) => v === "" || /^https:\/\/\S{4,}$/.test(v), "Paste the full link, starting https:// (for example https://meet.google.com/abc-defg-hij)."),
  }).safeParse(Object.fromEntries(form));
  if (!p.success) return first(p.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_batch_online", { p_batch: p.data.batch, p_url: p.data.online_url || null } as never);
  const r = say(error, "The online class link couldn't be saved.");
  if (!r.ok) return r;
  done(p.data.batch);
  revalidatePath(`/batch/${p.data.batch}/attendance`);
  return { ok: true, message: p.data.online_url ? "Online class link saved. Students see a Join button." : "Online class link removed." };
}

/** Takes one programme off a batch that runs several (0041). The batch keeps at least one. */
export async function removeProgramme(_: Result | null, form: FormData): Promise<Result> {
  await requireRole("ops", "super_admin", "partner");
  const p = z.object({ batch: z.uuid(), programme: z.uuid() }).safeParse(Object.fromEntries(form));
  if (!p.success) return { ok: false, message: "Unknown programme." };
  const supabase = await createClient();
  const { data: rows } = await supabase.from("batch_programme").select("programme_id, position")
    .eq("batch_id", p.data.batch).order("position");
  const keep = (rows ?? []).map((r) => r.programme_id as string).filter((id) => id !== p.data.programme);
  if (keep.length === 0) return { ok: false, message: "A batch needs at least one programme. Add another before removing this one." };
  const { error } = await supabase.rpc("set_batch_programmes", { p_batch: p.data.batch, p_programmes: keep } as never);
  const r = say(error, "The programme couldn't be removed.");
  if (!r.ok) return r;
  revalidatePath(`/batch/${p.data.batch}`);
  revalidatePath("/admin/batches");
  return { ok: true, message: "Programme removed from this batch." };
}

const EditAnnouncement = z.object({
  batch: z.uuid(),
  announcement: z.uuid(),
  title: z.string().trim().min(3, "Give the announcement a title of at least 3 characters.").max(120),
  body: z.string().trim().max(600, "Keep the message under 600 characters.").optional(),
  notify: z.literal("on").optional(),
});

/** Fix an announcement. Students are alerted again only if asked to. */
export async function editAnnouncement(_: Result | null, form: FormData): Promise<Result> {
  await requireRole("teacher", "ops", "super_admin", "partner");
  const p = EditAnnouncement.safeParse(Object.fromEntries(form));
  if (!p.success) return first(p.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("edit_announcement", {
    p_announcement: p.data.announcement, p_title: p.data.title, p_body: p.data.body ?? "", p_notify: p.data.notify === "on",
  });
  const r = say(error, "The announcement couldn't be saved.");
  if (!r.ok) return r;
  done(p.data.batch);
  return { ok: true, message: p.data.notify ? "Saved. Students get an alert about the change." : "Saved. Students see the new text; no new alert." };
}

/** Take an announcement down. It's kept in the audit trail. */
export async function removeAnnouncement(_: Result | null, form: FormData): Promise<Result> {
  await requireRole("teacher", "ops", "super_admin", "partner");
  const p = z.object({ batch: z.uuid(), announcement: z.uuid() }).safeParse(Object.fromEntries(form));
  if (!p.success) return { ok: false, message: "Unknown announcement." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_announcement", { p_announcement: p.data.announcement });
  const r = say(error, "The announcement couldn't be removed.");
  if (!r.ok) return r;
  done(p.data.batch);
  return { ok: true, message: "Announcement removed." };
}
