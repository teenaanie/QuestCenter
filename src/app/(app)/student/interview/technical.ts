"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { getSetting } from "@/lib/data";
import { say } from "@/lib/forms";

export type StartResult = { ok: true; url: string } | { ok: false; message: string };

/**
 * Records the start of a technical interview attempt (PRD FR-MI-6, FR-MI-8)
 * and returns NG's address. The attempt counts from this moment.
 */
export async function startTechnical(): Promise<StartResult> {
  await requireRole("student");
  const url = await getSetting<string>("interview.technical_url", "");
  if (!/^https:\/\//.test(url)) return { ok: false, message: "The technical interview link isn't set up yet. Please ask your teacher." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("start_technical_interview");
  if (error) {
    const r = say(error, "Could not start the technical interview. Try again.");
    return { ok: false, message: r.message ?? "Could not start the technical interview." };
  }
  revalidatePath("/student/interview");
  return { ok: true, url };
}
