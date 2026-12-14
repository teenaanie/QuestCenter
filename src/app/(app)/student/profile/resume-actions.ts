"use server";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { RESUME_BUCKET, RESUME_MAX_BYTES, cleanFileName, sniffResume } from "@/lib/resume";
import type { Result } from "@/lib/forms";

/**
 * A student uploads or replaces their resume. The file goes to the private
 * "resumes" bucket under their own folder; the database records it (and says
 * which old file to delete). Nobody else can upload for them.
 */
export async function uploadResume(_prev: Result | null, form: FormData): Promise<Result> {
  const me = await requireRole("student");
  const file = form.get("resume");
  if (!(file instanceof File) || file.size === 0) return { ok: false, message: "Choose your resume file first." };
  if (file.size > RESUME_MAX_BYTES) return { ok: false, message: "That file is over 4 MB. Save it as a smaller PDF and try again." };
  const buf = new Uint8Array(await file.arrayBuffer());
  const kind = sniffResume(buf.subarray(0, 16), file.name);
  if (!kind) return { ok: false, message: "Upload a PDF or Word file (.pdf, .doc or .docx)." };

  const path = `${me.profileId}/${randomUUID()}.${kind.ext}`;
  let admin;
  try { admin = createAdminClient(); } catch { return { ok: false, message: "Resume upload isn't set up yet. Please tell TQC." }; }
  const up = await admin.storage.from(RESUME_BUCKET).upload(path, buf, { contentType: kind.mime, upsert: false });
  if (up.error) return { ok: false, message: "Couldn't save the file. Please try again." };

  const supabase = await createClient();
  const { data: old, error } = await supabase.rpc("set_my_resume", {
    p_path: path, p_name: cleanFileName(file.name), p_mime: kind.mime, p_size: file.size,
  });
  if (error) {
    await admin.storage.from(RESUME_BUCKET).remove([path]);
    return { ok: false, message: "Couldn't save your resume. Please try again." };
  }
  if (typeof old === "string" && old) await admin.storage.from(RESUME_BUCKET).remove([old]);
  revalidatePath("/student/profile");
  return { ok: true, message: "Resume saved. Your teacher and the placement team can now see it." };
}

/** A student removes their resume. */
export async function removeResume(): Promise<Result> {
  await requireRole("student");
  const supabase = await createClient();
  const { data: old, error } = await supabase.rpc("remove_my_resume");
  if (error) return { ok: false, message: "Couldn't remove your resume. Please try again." };
  if (typeof old === "string" && old) {
    try { await createAdminClient().storage.from(RESUME_BUCKET).remove([old]); } catch { /* the record is gone; the file is unreachable */ }
  }
  revalidatePath("/student/profile");
  return { ok: true, message: "Resume removed." };
}
