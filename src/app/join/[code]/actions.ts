"use server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { say, phone, type Result } from "@/lib/forms";

const Join = z.object({
  code: z.string().regex(/^[a-z0-9]{8}$/),
  name: z.string().trim().min(2, "Enter your full name.").max(120),
  phone,
  degree: z.string().trim().max(60).optional(),
  year: z.string().trim().max(20).optional(),
  english_level: z.enum(["", "A1", "A2", "B1", "B2", "C1"]).optional(),
});

const SAID: Record<string, string> = {
  requested: "Thanks! Your teacher will approve your request soon. You'll see your batch here once they do.",
  already_requested: "You've already asked to join. Your teacher will approve it soon.",
  already_in_batch: "You're already in a batch. Ask your teacher if you need to move.",
};

/** Someone signed in through the join link asks for a place. Their teacher approves it. */
export async function askToJoin(_: Result | null, form: FormData): Promise<Result> {
  const p = Join.safeParse(Object.fromEntries(form));
  if (!p.success) return { ok: false, message: p.error.issues[0]?.message ?? "Check the form." };
  const background = Object.fromEntries(Object.entries({ degree: p.data.degree, year: p.data.year, english_level: p.data.english_level }).filter(([, v]) => v));
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("request_join", { p_code: p.data.code, p_name: p.data.name, p_phone: p.data.phone ?? null, p_background: background });
  const r = say(error, "Couldn't send your request. Please try again.");
  if (!r.ok) return r;
  return { ok: data === "requested", message: SAID[String(data)] ?? "Request sent." };
}
