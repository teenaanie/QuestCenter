"use server";
import { z } from "zod";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { readRows } from "@/lib/csv";
import { UPLOADS, MAX_UPLOAD_ROWS, isoDate, type UploadKind } from "@/lib/uploads";
import type { Result } from "@/lib/forms";
import { savePartner, saveContact, saveStaff, saveBatch } from "../admin/partners/actions";
import { addStudentToBatch } from "../batch/[id]/people/actions";

/**
 * "Upload list": each row goes through the same server action as the single
 * Add form, so the same checks, permissions and audit apply to every row.
 * Rows that fail are listed by number; the others are saved.
 */
const Input = z.object({
  kind: z.enum(Object.keys(UPLOADS) as [UploadKind, ...UploadKind[]]),
  context: z.string().max(60).optional().default(""),
  text: z.string().max(200_000),
});

type Action = (prev: Result | null, form: FormData) => Promise<Result>;

function fd(values: Record<string, string | undefined>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) if (v !== undefined && v !== "") f.set(k, v);
  return f;
}

const KIND_OF_PARTNER: Record<string, string> = { nonprofit: "nonprofit", ngo: "nonprofit", college: "college" };
const STAFF_ROLE: Record<string, string> = { placement: "placement", ops: "ops", operations: "ops", founder: "super_admin" };
const norm = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, "");

export async function uploadList(_: Result | null, form: FormData): Promise<Result> {
  await requireRole("teacher", "ops", "super_admin", "partner");
  const p = Input.safeParse({ kind: form.get("kind"), context: form.get("context") ?? "", text: form.get("text") ?? "" });
  if (!p.success) return { ok: false, message: "That upload wasn't valid. Reload the page and try again." };
  const { kind, context } = p.data;
  const spec = UPLOADS[kind];
  const { rows } = readRows(p.data.text, spec.columns);
  if (!rows.length) return { ok: false, message: "No rows found. Choose a CSV file or paste rows, with the columns of the template." };
  if (rows.length > MAX_UPLOAD_ROWS) return { ok: false, message: `Upload at most ${MAX_UPLOAD_ROWS} rows at a time; this has ${rows.length}.` };

  // Lookups for batches: partner names and programme codes the uploader can see.
  let partners = new Map<string, string>(), programmes = new Map<string, string>();
  if (kind === "batch") {
    const supabase = await createClient();
    const [pa, pr] = await Promise.all([
      supabase.from("partner_org").select("id, name").eq("active", true),
      supabase.from("programme").select("id, code, title").eq("active", true),
    ]);
    partners = new Map((pa.data ?? []).map((r) => [norm(r.name), r.id]));
    programmes = new Map((pr.data ?? []).flatMap((r) => [[norm(r.code), r.id], [norm(r.title), r.id]] as [string, string][]));
  }

  const saved: number[] = [];
  const already: number[] = [];
  const problems: string[] = [];
  for (const [i, r] of rows.entries()) {
    const n = i + 1;
    let action: Action, values: Record<string, string | undefined>;
    switch (kind) {
      case "partner": {
        const k = KIND_OF_PARTNER[norm(r.type ?? "")];
        if (!k) { problems.push(`Row ${n}: type must be non-profit or college.`); continue; }
        action = savePartner;
        values = { name: r.name, kind: k, city: r.city, contact_name: r.contact_name, contact_phone: r.contact_phone, contact_email: r.contact_email };
        // Only send the link fields when the file has them, so older files still work.
        if (r.about || r.website || r.maps_link) Object.assign(values, { about: r.about ?? "", website: r.website ?? "", maps_link: r.maps_link ?? "" });
        break;
      }
      case "contact": {
        const access = norm(r.access ?? "") || "none";
        if (!["none", "noaccess", "admin", "viewer"].includes(access)) { problems.push(`Row ${n}: access must be blank, admin or viewer.`); continue; }
        action = saveContact;
        values = { partner: context, name: r.name, role_title: r.role, phone: r.phone, email: r.email, access: access === "noaccess" ? "none" : access };
        break;
      }
      case "teacher":
        action = saveStaff;
        values = { role: "teacher", home: context, name: r.name, email: r.email, phone: r.phone, qualification: r.qualification, city: r.city, notes: r.notes };
        break;
      case "staff": {
        const role = STAFF_ROLE[norm(r.role ?? "")];
        if (!role) { problems.push(`Row ${n}: role must be placement, ops or founder.`); continue; }
        action = saveStaff;
        values = { role, name: r.name, email: r.email, phone: r.phone };
        break;
      }
      case "batch": {
        const partner = context || partners.get(norm(r.partner ?? ""));
        const programme = programmes.get(norm(r.programme ?? ""));
        if (!partner) { problems.push(`Row ${n}: no partner called "${r.partner ?? ""}".`); continue; }
        if (!programme) { problems.push(`Row ${n}: no programme "${r.programme ?? ""}". Use its code, e.g. TQDA-01.`); continue; }
        action = saveBatch;
        values = { partner, programme, name: r.name, starts_on: isoDate(r.starts_on ?? ""), ends_on: isoDate(r.ends_on ?? ""),
          cadence: norm(r.plan ?? "") || "weekly", classroom_url: r.classroom_link };
        break;
      }
      case "student":
        action = addStudentToBatch;
        values = { batch: context, name: r.name, email: r.email, degree: r.degree, year: r.year, english_level: (r.english_level ?? "").toUpperCase() };
        break;
    }
    try {
      const res = await action(null, fd(values));
      if (res.ok && / is already in this batch/.test(res.message ?? "")) already.push(n);
      else if (res.ok) saved.push(n);
      else problems.push(`Row ${n}${r.name ? ` (${r.name})` : ""}: ${res.message ?? "not saved"}`);
    } catch {
      problems.push(`Row ${n}: couldn't be saved just now.`);
    }
  }
  const head = `${saved.length} of ${rows.length} ${spec.noun} added.${already.length ? ` ${already.length} already in this batch, left as they were.` : ""}`;
  if (!problems.length) return { ok: true, message: head };
  return { ok: false, message: `${head} ${problems.length} not added: ${problems.slice(0, 15).join(" · ")}${problems.length > 15 ? ` · and ${problems.length - 15} more` : ""}` };
}
