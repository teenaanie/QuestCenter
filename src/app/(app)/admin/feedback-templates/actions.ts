"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { say, stillUnchanged, type Result } from "@/lib/forms";
import { parseQuestions } from "@/lib/feedback";

const Template = z.object({
  id: z.union([z.uuid(), z.literal("")]).optional(),
  title: z.string().trim().min(3, "Write a title of at least 3 characters.").max(80, "Keep the title under 80 characters."),
  description: z.string().trim().max(300, "Keep the description under 300 characters.").optional(),
  questions: z.string().max(8000),
  sort: z.coerce.number().int().min(1).max(999).optional(),
  active: z.enum(["1", "0"]).optional(),
});

/** Add or edit a feedback template (ops and founders). Teachers start their forms from these. */
export async function saveTemplate(_: Result | null, form: FormData): Promise<Result> {
  await requireRole("ops", "super_admin");
  const t = Template.safeParse(Object.fromEntries(form));
  if (!t.success) return { ok: false, message: t.error.issues[0]?.message };
  const parsed = parseQuestions(t.data.questions);
  if (!parsed.ok) return { ok: false, message: parsed.message };
  const supabase = await createClient();
  const fresh = await stillUnchanged(supabase, "template", t.data.id, String(form.get("seen_at") ?? ""));
  if (!fresh.ok) return fresh;
  const { error } = await supabase.rpc("save_feedback_template", {
    p_template: t.data.id || null, p_title: t.data.title, p_description: t.data.description ?? "",
    p_questions: parsed.questions, p_sort: t.data.sort ?? 100, p_active: t.data.active !== "0",
  });
  const r = say(error, "That couldn't be saved. Please try again.");
  if (!r.ok) return r;
  revalidatePath("/admin/feedback-templates");
  return { ok: true, message: t.data.id ? "Saved. New forms will use this version." : `“${t.data.title}” added.` };
}
