"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { say, stillUnchanged, type Result } from "@/lib/forms";
import { parseModules } from "@/lib/modules";

const Programme = z.object({
  id: z.union([z.uuid(), z.literal("")]).optional(),
  code: z.string().trim().regex(/^[A-Za-z0-9-]{2,20}$/, "Use a short code like TQDA-01."),
  title: z.string().trim().min(3, "Enter the title.").max(120),
  hours: z.coerce.number().int().min(1, "Enter the hours.").max(2000),
  modules: z.string().max(20000),
  active: z.enum(["1", "0"]).optional(),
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
  const { error } = await supabase.rpc("save_programme", {
    p_programme: p.data.id || null, p_code: p.data.code, p_title: p.data.title, p_hours: p.data.hours,
    p_modules: parsed.modules, p_active: p.data.active !== "0",
  });
  const r = say(error, "That couldn't be saved. Is the code already used?");
  if (!r.ok) return r;
  revalidatePath("/programmes");
  return { ok: true, message: p.data.id ? "Saved." : `${p.data.code.toUpperCase()} added.` };
}
