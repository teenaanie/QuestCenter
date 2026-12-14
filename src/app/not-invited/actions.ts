"use server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { say, type Result } from "@/lib/forms";

const SAID: Record<string, string> = {
  asked: "Thanks. We've told the TQC team. They'll add you, usually within a working day.",
  already_asked: "You've already asked today. The TQC team will get back to you.",
  already_in: "You're already in TheQuestConnect. Reload the page.",
};

/** "Ask TQC to add me": tells ops which email this person signed in with (once a day at most). */
export async function askForAccess(_: Result | null, form: FormData): Promise<Result> {
  const p = z.object({ name: z.string().trim().min(2, "Enter your name.").max(120), note: z.string().trim().max(300).optional() })
    .safeParse(Object.fromEntries(form));
  if (!p.success) return { ok: false, message: p.error.issues[0]?.message };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("request_access", { p_name: p.data.name, p_note: p.data.note ?? "" });
  const r = say(error, "Couldn't send that. Please try again.");
  return r.ok ? { ok: true, message: SAID[String(data)] ?? "Sent." } : r;
}
