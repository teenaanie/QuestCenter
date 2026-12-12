"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { say, stillUnchanged, type Result } from "@/lib/forms";
import { parseModules } from "@/lib/modules";
import { webLink } from "@/lib/links";

const Programme = z.object({
  id: z.union([z.uuid(), z.literal("")]).optional(),
  code: z.string().trim().regex(/^[A-Za-z0-9-]{2,20}$/, "Use a short code like TQDA-01."),
  title: z.string().trim().min(3, "Enter the title.").max(120),
  hours: z.coerce.number().int().min(1, "Enter the hours.").max(2000),
  modules: z.string().max(20000),
  active: z.enum(["1", "0"]).optional(),
  about: z.string().trim().max(1500, "Keep About under 1500 characters.").optional().transform((v) => v || null),
  website: webLink,
});

/** Add or edit a programme and its module list (ops and founders). */
export async function saveProgramme(_: Result | null, form: FormData): Promise<Result> {
  await requireRole("ops", "super_admin");
  const p = Programme.safeParse(Object.fromEntries(form));
  if (!p.success) return { ok: false, message: p.error.issues[0]?.message };
  const parsed = parseModules(p.data.modules);
  if (!parsed.ok) return { ok: false, message: parsed.message };
  const supabase = await createClient();
  const fresh = await stillUnchanged(supabase, "programme", p.data.id, String(form.get("seen_at") ?? ""));
  if (!fresh.ok) return fresh;
  const { data: pid, error } = await supabase.rpc("save_programme", {
    p_programme: p.data.id || null, p_code: p.data.code, p_title: p.data.title, p_hours: p.data.hours,
    p_modules: parsed.modules, p_active: p.data.active !== "0",
  });
  const r = say(error, "That couldn't be saved. Is the code already used?");
  if (!r.ok) return r;
  if (form.has("about") || form.has("website")) {
    const a = await supabase.rpc("set_programme_about", { p_programme: pid, p_about: p.data.about, p_website: p.data.website } as never);
    if (a.error) { revalidatePath("/programmes"); return { ok: false, message: `Saved, but not About/website: ${say(a.error, "check them").message}` }; }
  }
  revalidatePath("/programmes");
  revalidatePath("/student/batch");
  return { ok: true, message: p.data.id ? "Saved." : `${p.data.code.toUpperCase()} added.` };
}
