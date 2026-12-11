"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

import { say, type Result } from "@/lib/forms";

const Setting = z.object({
  key: z.string().regex(/^[a-z0-9_.]{2,60}$/),
  kind: z.enum(["number", "url", "model"]),
  value: z.string().trim().min(1, "Enter a value.").max(300),
});

/** Change one setting. The database checks the key, the range and who may change it. */
export async function saveSetting(_: Result | null, form: FormData): Promise<Result> {
  await requireRole("ops", "super_admin");
  const p = Setting.safeParse(Object.fromEntries(form));
  if (!p.success) return { ok: false, message: p.error.issues[0]?.message };
  let value: number | string = p.data.value;
  if (p.data.kind === "number") {
    value = Number(p.data.value);
    if (!Number.isFinite(value)) return { ok: false, message: "Enter a number." };
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("update_setting", { p_key: p.data.key, p_value: value });
  const r = say(error, "The setting couldn't be saved.");
  if (r.ok) { revalidatePath("/admin/settings"); return { ok: true, message: "Saved." }; }
  return r;
}
