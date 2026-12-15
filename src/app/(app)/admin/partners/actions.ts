"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { say, first, email, name, optText, optionalEmail, phone, address, checkbox, seenAt, stillUnchanged, type Result } from "@/lib/forms";
import { mapsLink, webLink } from "@/lib/links";

/**
 * Everything on a partner's page: details, contacts, teachers, partner users
 * and batches. Ops and founders may change any partner; a partner admin only
 * their own. The database functions check that, and audit every change.
 */

function refresh(partner?: string | null) {
  revalidatePath("/admin/partners");
  revalidatePath("/partner/organisation");
  if (partner) revalidatePath(`/admin/partners/${partner}`);
  revalidatePath("/teachers");
  revalidatePath("/batch/[id]", "page");
}

const WHO = ["ops", "super_admin", "partner"] as const;
const uuid = z.uuid();

// ---------------------------------------------------------------- partner

const PartnerForm = z.object({
  partner: z.uuid().optional().or(z.literal("").transform(() => undefined)),
  name: z.string().trim().min(2, "Name must be at least 2 characters.").max(120),
  kind: z.enum(["nonprofit", "college", "tqc"]),
  ...address,
  seen_at: seenAt,
  // Optional first contact, when adding a partner.
  contact_name: optText(120),
  contact_phone: phone,
  contact_email: optionalEmail.optional(),
  about: z.string().trim().max(1000, "Keep About under 1000 characters.").optional().transform((v) => v || null),
  website: webLink,
  maps_link: mapsLink,
});

export async function savePartner(_: Result | null, form: FormData): Promise<Result> {
  await requireRole(...WHO);
  const p = PartnerForm.safeParse(Object.fromEntries(form));
  if (!p.success) return first(p.error);
  const d = p.data;
  if (!d.partner && d.kind === "tqc") return { ok: false, message: "Choose non-profit or college." };
  const supabase = await createClient();
  const { data: id, error } = await supabase.rpc("save_partner", {
    p_partner: d.partner ?? null, p_name: d.name, p_kind: d.kind,
    p_address_line: d.address_line, p_city: d.city, p_state: d.state, p_pin: d.pin, p_seen_at: d.seen_at,
  } as never);
  const r = say(error, "The partner couldn't be saved.");
  if (!r.ok) return r;
  // About, website and Maps link: only when the form has those fields, so other forms don't clear them.
  if (form.has("maps_link") || form.has("website") || form.has("about")) {
    const l = await supabase.rpc("set_partner_links", { p_partner: id, p_about: d.about, p_website: d.website, p_maps: d.maps_link } as never);
    if (l.error) { refresh(id as string); return { ok: false, message: `Saved, but the About/website/Maps link wasn't: ${say(l.error, "check them").message}` }; }
  }
  if (!d.partner && d.contact_name) {
    if (!d.contact_phone && !d.contact_email) {
      refresh(id as string);
      return { ok: true, message: `${d.name} added. Add the contact's phone or email on the partner's page.` };
    }
    const c = await supabase.rpc("save_partner_contact", {
      p_contact: null, p_partner: id, p_name: d.contact_name, p_role_title: null, p_phone: d.contact_phone,
      p_email: d.contact_email ?? null, p_primary: true, p_notes: null,
      p_address_line: null, p_city: null, p_state: null, p_pin: null,
    } as never);
    if (c.error) { refresh(id as string); return { ok: false, message: `${d.name} added, but the contact wasn't: ${say(c.error, "check it").message}` }; }
  }
  refresh(id as string);
  return { ok: true, message: d.partner ? "Saved." : `${d.name} added.` };
}

export async function setPartnerActive(_: Result | null, form: FormData): Promise<Result> {
  await requireRole("ops", "super_admin");
  const p = z.object({ partner: uuid, active: z.enum(["1", "0"]) }).safeParse(Object.fromEntries(form));
  if (!p.success) return first(p.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_partner_active", { p_partner: p.data.partner, p_active: p.data.active === "1" });
  const r = say(error, "That couldn't be saved.");
  if (r.ok) refresh(p.data.partner);
  return r.ok ? { ok: true, message: p.data.active === "1" ? "Restored." : "Archived." } : r;
}

// ---------------------------------------------------------------- contacts

const ContactForm = z.object({
  partner: uuid,
  contact: z.uuid().optional().or(z.literal("").transform(() => undefined)),
  name,
  role_title: optText(80),
  phone,
  email: optionalEmail,
  primary: checkbox,
  notes: optText(1000),
  access: z.enum(["none", "admin", "viewer", "keep"], { error: "Choose no access, admin or viewer." }).optional().default("keep"),
  ...address,
  maps_link: mapsLink,
});

export async function saveContact(_: Result | null, form: FormData): Promise<Result> {
  await requireRole(...WHO);
  const p = ContactForm.safeParse(Object.fromEntries(form));
  if (!p.success) return first(p.error);
  const d = p.data;
  if (!d.phone && !d.email) return { ok: false, message: "Give a phone number or an email address for the contact." };
  const supabase = await createClient();
  const fresh = await stillUnchanged(supabase, "contact", d.contact, String(form.get("seen_at") ?? ""));
  if (!fresh.ok) return fresh;
  if ((d.access === "admin" || d.access === "viewer") && !d.email) {
    return { ok: false, message: "Give an email address (the Google account they'll use) to give portal access." };
  }
  const { data: cid, error } = await supabase.rpc("save_contact", {
    p_contact: d.contact ?? null, p_partner: d.partner, p_name: d.name, p_role_title: d.role_title,
    p_phone: d.phone, p_email: d.email, p_primary: d.primary, p_notes: d.notes,
    p_address_line: d.address_line, p_city: d.city, p_state: d.state, p_pin: d.pin, p_access: d.access,
  } as never);
  const r = say(error, "The contact couldn't be saved.");
  if (r.ok && form.has("maps_link")) {
    const m = await supabase.rpc("set_contact_maps", { p_contact: cid, p_maps: d.maps_link } as never);
    if (m.error) { refresh(d.partner); return { ok: false, message: `Contact saved, but not the Maps link: ${say(m.error, "check it").message}` }; }
  }
  if (r.ok) refresh(d.partner);
  return r.ok ? { ok: true, message: d.contact ? "Contact saved." : `${d.name} added.` } : r;
}

export async function makePrimary(_: Result | null, form: FormData): Promise<Result> {
  await requireRole(...WHO);
  const p = z.object({ contact: uuid, partner: uuid }).safeParse(Object.fromEntries(form));
  if (!p.success) return first(p.error);
  const supabase = await createClient();
  const { data: c } = await supabase.from("partner_contact").select("*").eq("id", p.data.contact).maybeSingle();
  if (!c) return { ok: false, message: "That contact is no longer there. Reload the page." };
  const { error } = await supabase.rpc("save_partner_contact", {
    p_contact: c.id, p_partner: c.partner_id, p_name: c.name, p_role_title: c.role_title, p_phone: c.phone, p_email: c.email,
    p_primary: true, p_notes: c.notes, p_address_line: c.address_line, p_city: c.city, p_state: c.state, p_pin: c.pin,
  } as never);
  const r = say(error, "That couldn't be saved.");
  if (r.ok) refresh(p.data.partner);
  return r.ok ? { ok: true, message: `${c.name} is now the primary contact.` } : r;
}

export async function removeContact(_: Result | null, form: FormData): Promise<Result> {
  await requireRole(...WHO);
  const p = z.object({ contact: uuid, partner: uuid }).safeParse(Object.fromEntries(form));
  if (!p.success) return first(p.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_partner_contact", { p_contact: p.data.contact });
  const r = say(error, "That couldn't be removed.");
  if (r.ok) refresh(p.data.partner);
  return r.ok ? { ok: true, message: "Contact removed." } : r;
}

// ---------------------------------------------------------------- teachers, partner users, staff

const StaffForm = z.object({
  profile: z.uuid().optional().or(z.literal("").transform(() => undefined)),
  role: z.enum(["teacher", "partner", "placement", "ops", "super_admin"]),
  email,
  name,
  home: z.uuid().optional().or(z.literal("").transform(() => undefined)),
  level: z.enum(["admin", "viewer", ""]).optional().transform((v) => v || null),
  active: checkbox,
  is_new: z.string().optional(),
  phone,
  qualification: optText(200),
  notes: optText(1000),
  ...address,
  seen_at: seenAt,
  back: z.string().optional(),
  maps_link: mapsLink,
});

export async function saveStaff(_: Result | null, form: FormData): Promise<Result> {
  await requireRole(...WHO);
  const p = StaffForm.safeParse(Object.fromEntries(form));
  if (!p.success) return first(p.error);
  const d = p.data;
  if (d.role === "partner" && !d.home) return { ok: false, message: "Choose the partner organisation." };
  const supabase = await createClient();
  const { data: sid, error } = await supabase.rpc("save_staff", {
    p_profile: d.profile ?? null, p_role: d.role, p_email: d.email, p_name: d.name, p_home: d.home ?? null,
    p_level: d.role === "partner" ? d.level ?? "admin" : null,
    // A new person is always switched on; an edit uses the "can sign in" box.
    p_active: d.profile ? d.active : true,
    p_phone: d.phone, p_qualification: d.qualification, p_notes: d.notes,
    p_address_line: d.address_line, p_city: d.city, p_state: d.state, p_pin: d.pin, p_seen_at: d.seen_at,
  } as never);
  const r = say(error, "That person couldn't be saved.");
  if (!r.ok) return r;
  if (form.has("maps_link")) {
    const m = await supabase.rpc("set_staff_maps", { p_profile: sid, p_maps: d.maps_link } as never);
    if (m.error) { refresh(d.home); return { ok: false, message: `Saved, but not the Maps link: ${say(m.error, "check it").message}` }; }
  }
  refresh(d.home);
  revalidatePath("/admin/staff");
  return { ok: true, message: d.profile ? "Saved." : `${d.name} added. They can sign in with Google or an email link using ${d.email}.` };
}

export async function setPartnerTeacher(_: Result | null, form: FormData): Promise<Result> {
  await requireRole("ops", "super_admin");
  const p = z.object({ partner: uuid, teacher: z.uuid("Choose a teacher."), on: z.enum(["1", "0"]) }).safeParse(Object.fromEntries(form));
  if (!p.success) return first(p.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_partner_teacher", { p_partner: p.data.partner, p_teacher: p.data.teacher, p_on: p.data.on === "1" });
  const r = say(error, "That couldn't be saved.");
  if (r.ok) refresh(p.data.partner);
  return r.ok ? { ok: true, message: p.data.on === "1" ? "Teacher linked to this partner." : "Teacher unlinked." } : r;
}

// ---------------------------------------------------------------- batches

const SLOT_ROWS = 7;

const BatchForm = z.object({
  batch: z.uuid().optional().or(z.literal("").transform(() => undefined)),
  partner: z.uuid("Choose a partner."),
  programmes: z.array(z.uuid()).min(1, "Tick at least one programme.").max(6, "A batch can have up to 6 programmes."),
  name: z.string().trim().min(2, "Give the batch a name.").max(120),
  starts_on: z.iso.date("Choose a start date."),
  ends_on: z.iso.date("Choose an end date."),
  cadence: z.enum(["weekly", "monthly"]),
  classroom_url: z.string().trim().max(300).optional().transform((v) => v || null)
    .refine((v) => v === null || /^https:\/\/classroom\.google\.com\/\S+$/.test(v), "Paste the class link from Google Classroom (it starts https://classroom.google.com/)."),
  seen_at: seenAt,
  location: z.string().trim().max(300, "Keep the class location under 300 characters.").optional().transform((v) => v || null),
  location_maps_link: mapsLink,
}).refine((b) => b.ends_on > b.starts_on, { message: "The end date must be after the start date." });

/** Timetable rows arrive as slot_day_0, slot_start_0, slot_end_0 ... */
function readSlots(form: FormData): { slots: { weekday: number; start: string; end: string; online: boolean }[] } | { error: string } {
  const slots: { weekday: number; start: string; end: string; online: boolean }[] = [];
  for (let i = 0; i < SLOT_ROWS; i++) {
    const day = String(form.get(`slot_day_${i}`) ?? "");
    const start = String(form.get(`slot_start_${i}`) ?? "");
    const end = String(form.get(`slot_end_${i}`) ?? "");
    if (!day && !start && !end) continue;
    if (!/^[1-7]$/.test(day) || !/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end)) {
      return { error: `Class ${i + 1}: choose a day, a start time and an end time.` };
    }
    if (end <= start) return { error: `Class ${i + 1}: the end time must be after the start time.` };
    // The same day and times twice is saved once.
    if (slots.some((x) => x.weekday === Number(day) && x.start === start && x.end === end)) continue;
    const clash = slots.find((x) => x.weekday === Number(day) && start < x.end && x.start < end);
    if (clash) return { error: `Class ${i + 1} overlaps another class on the same day (${clash.start}–${clash.end}). Change or remove one of them.` };
    slots.push({ weekday: Number(day), start, end, online: form.get(`slot_online_${i}`) === "on" });
  }
  return { slots };
}

export async function saveBatch(_: Result | null, form: FormData): Promise<Result> {
  await requireRole(...WHO);
  const p = BatchForm.safeParse({ ...Object.fromEntries(form), programmes: [...new Set(form.getAll("programmes").map(String))] });
  if (!p.success) return first(p.error);
  const s = readSlots(form);
  if ("error" in s) return { ok: false, message: s.error };
  const d = p.data;
  const supabase = await createClient();
  const { data: id, error } = await supabase.rpc("save_batch", {
    p_batch: d.batch ?? null, p_partner: d.partner, p_programme: d.programmes[0], p_name: d.name,
    p_starts: d.starts_on, p_ends: d.ends_on, p_cadence: d.cadence, p_classroom_url: d.classroom_url,
    p_slots: s.slots, p_seen_at: d.seen_at,
  } as never);
  const r = say(error, "The batch couldn't be saved.");
  if (!r.ok) return r;
  const g = await supabase.rpc("set_batch_programmes", { p_batch: id, p_programmes: d.programmes } as never);
  if (g.error) { refresh(d.partner); return { ok: false, message: `Batch saved, but not its programmes: ${say(g.error, "check them").message}` }; }
  if (form.has("online_url")) {
    const url = String(form.get("online_url") ?? "").trim();
    const o = await supabase.rpc("set_batch_online", { p_batch: id, p_url: url || null } as never);
    if (o.error) { refresh(d.partner); return { ok: false, message: `Batch saved, but not the online class link: ${say(o.error, "check it").message}` }; }
  }
  if (form.has("location") || form.has("location_maps_link")) {
    const l = await supabase.rpc("set_batch_location", { p_batch: id, p_location: d.location, p_maps: d.location_maps_link } as never);
    if (l.error) { refresh(d.partner); return { ok: false, message: `Batch saved, but not the class location: ${say(l.error, "check it").message}` }; }
  }
  refresh(d.partner);
  revalidatePath("/admin/batches");
  revalidatePath(`/batch/${id}`);
  return { ok: true, message: d.batch ? "Batch saved." : `${d.name} added. Open it to add teachers and students.` };
}

export async function setBatchArchived(_: Result | null, form: FormData): Promise<Result> {
  await requireRole(...WHO);
  const p = z.object({ batch: uuid, partner: uuid, archived: z.enum(["1", "0"]) }).safeParse(Object.fromEntries(form));
  if (!p.success) return first(p.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_batch_archived", { p_batch: p.data.batch, p_archived: p.data.archived === "1" });
  const r = say(error, "That couldn't be saved.");
  if (r.ok) { refresh(p.data.partner); revalidatePath("/admin/batches"); }
  return r.ok ? { ok: true, message: p.data.archived === "1" ? "Batch archived." : "Batch restored." } : r;
}
