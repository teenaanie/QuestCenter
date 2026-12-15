"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { visibleBatches } from "@/lib/data";
import { AiUnavailable } from "@/lib/ai";
import { askTutor, looksDistressed } from "@/lib/tutor";

export type AskResult = { ok: boolean; message?: string; helpline?: boolean };

const Question = z.string().trim().min(3, "Type a question first.").max(1000, "Please keep it under 1,000 characters.");

export async function ask(_: AskResult | null, form: FormData): Promise<AskResult> {
  const me = await requireRole("student");
  const q = Question.safeParse(form.get("question"));
  if (!q.success) return { ok: false, message: q.error.issues[0]?.message };

  const [batch] = await visibleBatches();
  if (!batch) return { ok: false, message: "You aren't in a batch yet, so the tutor doesn't know your course." };

  const supabase = await createClient();
  const { data: recent } = await supabase
    .from("tutor_message").select("question, answer").eq("student_id", me.profileId)
    .gte("created_at", new Date(Date.now() - 2 * 3600_000).toISOString())
    .order("created_at", { ascending: false }).limit(2);

  try {
    const reply = await askTutor({
      profileId: me.profileId,
      programmeId: batch.programmeId,
      programmeIds: batch.programmeIds,
      programmeTitle: batch.programmeTitle,
      question: q.data,
      recent: (recent ?? []).reverse(),
    });
    const { error } = await supabase.from("tutor_message").insert({
      student_id: me.profileId,
      question: q.data,
      answer: reply.answer.slice(0, 8000),
      citations: { items: reply.citations, talkToUs: reply.suggestTalkToUs },
      general: reply.general,
      flagged: reply.distress,
    });
    if (error) console.error("tutor_message insert failed", { code: error.code });
    revalidatePath("/student/tutor");
    return { ok: true, helpline: reply.distress };
  } catch (e) {
    // Even if the AI is unavailable, a student in distress must see the helpline.
    const helpline = looksDistressed(q.data);
    if (e instanceof AiUnavailable) return { ok: false, message: e.message, helpline };
    console.error("tutor failed", e instanceof Error ? e.message : e);
    return { ok: false, message: "The tutor couldn't answer just now. Please try again.", helpline };
  }
}

