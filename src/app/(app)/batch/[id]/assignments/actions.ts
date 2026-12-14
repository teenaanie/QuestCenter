"use server";
import { z } from "zod";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { say, type Result } from "@/lib/forms";

/** A teacher reminds everyone in the batch who hasn't handed this assignment in. */
export async function remindNow(_: Result | null, form: FormData): Promise<Result> {
  await requireRole("teacher", "ops", "super_admin");
  const id = z.uuid().safeParse(form.get("coursework"));
  if (!id.success) return { ok: false, message: "Pick an assignment." };
  const { data, error } = await (await createClient()).rpc("remind_assignment_now", { p_coursework: id.data });
  if (error) return say(error, "Couldn't send the reminder.");
  const n = Number(data ?? 0);
  return { ok: true, message: n === 0 ? "Everyone has handed it in; no reminder needed." : `Reminder sent to ${n} ${n === 1 ? "student" : "students"}.` };
}
