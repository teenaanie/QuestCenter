"use server";
import { z } from "zod";
import { requireRole } from "@/lib/session";
import { AiUnavailable } from "@/lib/ai";
import { askTutor, type TutorReply } from "@/lib/tutor";

export type PreviewResult = { ok: boolean; message?: string; question?: string; reply?: TutorReply };

/** Lets ops and teachers try the tutor on a course. Nothing is saved except the usage log. */
export async function previewTutor(_: PreviewResult | null, form: FormData): Promise<PreviewResult> {
  const me = await requireRole("teacher", "ops", "super_admin");
  const p = z.object({
    programmeId: z.uuid(),
    programmeTitle: z.string().max(160),
    question: z.string().trim().min(3, "Type a question first.").max(1000),
  }).safeParse({ programmeId: form.get("programmeId"), programmeTitle: form.get("programmeTitle"), question: form.get("question") });
  if (!p.success) return { ok: false, message: p.error.issues[0]?.message };
  try {
    const reply = await askTutor({ profileId: me.profileId, ...p.data, recent: [] });
    return { ok: true, question: p.data.question, reply };
  } catch (e) {
    if (e instanceof AiUnavailable) return { ok: false, message: e.message };
    console.error("tutor preview failed", e instanceof Error ? e.message : e);
    return { ok: false, message: "The tutor couldn't answer just now." };
  }
}
