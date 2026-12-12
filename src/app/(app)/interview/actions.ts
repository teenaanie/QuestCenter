"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { AiUnavailable } from "@/lib/ai";
import { checkVoiceCap, speakReply } from "@/lib/interview/voice";
import { sarvamConfigured } from "@/lib/sarvam";
import { topicById } from "@/lib/interview/content";
import { HARD_STOP_MS, TARGET_END_MS } from "@/lib/interview/director";
import { evaluateInterview, partnerTurn, type StoredTurn } from "@/lib/interview/run";

type Result = { ok: boolean; message?: string };

const MAX_LEARNER_TURNS = 60;

export async function startInterview(_: Result | null, form: FormData): Promise<Result> {
  await requireRole("student");
  const bundle = topicById(String(form.get("topic") ?? ""));
  if (!bundle) return { ok: false, message: "Choose a topic first." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("start_interview", {
    p_topic: bundle.topic.id, p_title: bundle.topic.title, p_opening: bundle.opening, p_first_subtopic: bundle.subtopics[0].id,
  });
  if (error) return { ok: false, message: error.code === "P0001" ? error.message : "The interview couldn't start. Please try again." };
  redirect(`/interview/${data}`);
}

export type TurnView = {
  id: string; seq: number; speaker: "learner" | "partner"; text: string; input_mode: string; disputed: boolean;
};

export type SendResult =
  | { ok: true; learner: TurnView; partner: TurnView | null; remainingMs: number; over: boolean; note?: string;
      /** Maya's reply already voiced by Sarvam (base64 WAV), when the screen asked for it. */
      audio?: string | null }
  | { ok: false; code: "TIME_UP" | "NOT_ACTIVE" | "TOO_MANY" | "INVALID" | "FAILED"; message: string };

const Send = z.object({
  sessionId: z.uuid(),
  clientId: z.uuid(),
  text: z.string().trim().min(1, "Say or type something first.").max(1200, "Please keep each answer under 1,200 characters."),
  inputMode: z.enum(["voice", "text"]),
  timing: z.object({ delay_ms: z.number().int().min(0).max(600_000), speak_ms: z.number().int().min(0).max(600_000).nullable() }).optional(),
  /** Voice the reply on the server in this same request (Sarvam read-aloud is on). */
  voice: z.boolean().optional(),
});

const TURN_COLUMNS = "id, seq, speaker, text, input_mode, disputed, elapsed_ms, generation, timing";

async function loadOwnActive(sessionId: string, profileId: string) {
  const supabase = await createClient();
  const { data: s } = await supabase.from("interview_session")
    .select("id, student_id, state, started_at, topic_id").eq("id", sessionId).maybeSingle();
  if (!s || s.student_id !== profileId) return { supabase, s: null };
  return { supabase, s };
}

/** One answer from the student, and the partner's reply. */
export async function sendTurn(input: z.input<typeof Send>): Promise<SendResult> {
  const me = await requireRole("student");
  const parsed = Send.safeParse(input);
  if (!parsed.success) return { ok: false, code: "INVALID", message: parsed.error.issues[0]?.message ?? "That answer could not be sent." };
  const { sessionId, clientId, text, inputMode, timing, voice } = parsed.data;

  const { supabase, s } = await loadOwnActive(sessionId, me.profileId);
  if (!s || s.state !== "active") return { ok: false, code: "NOT_ACTIVE", message: "This interview has ended." };
  const bundle = topicById(s.topic_id ?? "");
  if (!bundle) return { ok: false, code: "FAILED", message: "This interview's topic is no longer available." };

  // Time comes from the server clock, never the browser.
  const elapsed = Date.now() - new Date(s.started_at).getTime();
  if (elapsed > HARD_STOP_MS) return { ok: false, code: "TIME_UP", message: "The time for this interview is over. Finish to see your report." };

  const { data: rows } = await supabase.from("interview_turn").select(TURN_COLUMNS + ", client_message_id").eq("session_id", sessionId).order("seq");
  const all = (rows ?? []) as unknown as (StoredTurn & TurnView & { client_message_id: string | null })[];

  // A resend after a dropped connection returns what was already saved.
  const dup = all.find((t) => t.client_message_id === clientId);
  if (dup) {
    const reply = all.find((t) => t.seq === dup.seq + 1 && t.speaker === "partner") ?? null;
    return { ok: true, learner: view(dup), partner: reply ? view(reply) : null, remainingMs: Math.max(0, TARGET_END_MS - elapsed), over: reply?.generation?.move === "goodbye" };
  }
  if (all.at(-1)?.generation?.move === "goodbye") return { ok: false, code: "TIME_UP", message: "The interview is over. Finish to see your report." };
  if (all.filter((t) => t.speaker === "learner").length >= MAX_LEARNER_TURNS) return { ok: false, code: "TOO_MANY", message: "That's the most answers one interview can take. Finish to see your report." };

  const seq = (all.at(-1)?.seq ?? -1) + 1;
  const { data: learner, error: e1 } = await supabase.from("interview_turn").insert({
    session_id: sessionId, seq, speaker: "learner", text, elapsed_ms: elapsed, input_mode: inputMode,
    client_message_id: clientId, timing: inputMode === "voice" ? timing ?? null : null,
  }).select(TURN_COLUMNS).single();
  if (e1 || !learner) return { ok: false, code: "FAILED", message: "Your answer couldn't be saved. Check your connection and send it again." };

  const turns: StoredTurn[] = [...all, learner as unknown as StoredTurn];
  // The voice budget is checked while Claude writes the reply.
  const voiceAllowed = voice && sarvamConfigured() ? checkVoiceCap().then(() => true, () => false) : Promise.resolve(false);
  const reply = await partnerTurn({ profileId: me.profileId, sessionId, bundle, turns, elapsedMs: elapsed, latest: text });
  // Sarvam voices the reply while it is being saved.
  const audioP = speakReply({ profileId: me.profileId, sessionId, text: reply.text, allowed: voiceAllowed });
  const { data: partner } = await supabase.from("interview_turn").insert({
    session_id: sessionId, seq: seq + 1, speaker: "partner", text: reply.text, elapsed_ms: Date.now() - new Date(s.started_at).getTime(),
    input_mode: "system",
    generation: { subtopic_index: reply.direction.subtopic_index, subtopic_id: reply.direction.subtopic_id, move: reply.direction.move, phase: reply.direction.phase, origin: reply.origin },
  }).select(TURN_COLUMNS).single();

  return {
    ok: true, learner: view(learner as unknown as TurnView), partner: partner ? view(partner as unknown as TurnView) : null,
    remainingMs: Math.max(0, TARGET_END_MS - elapsed), over: reply.direction.conversation_over,
    note: reply.origin === "fallback" ? "The AI was slow, so a standard question was used." : undefined,
    audio: partner ? await audioP : null,
  };
}

function view(t: TurnView): TurnView {
  return { id: t.id, seq: t.seq, speaker: t.speaker, text: t.text, input_mode: t.input_mode, disputed: t.disputed };
}

export async function flagTurn(turnId: string): Promise<Result> {
  await requireRole("student");
  if (!z.uuid().safeParse(turnId).success) return { ok: false, message: "Unknown line." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("flag_interview_turn", { p_turn: turnId });
  return error ? { ok: false, message: "That couldn't be saved." } : { ok: true };
}

/** End the interview and score it. Safe to call again if scoring failed. */
export async function finishInterview(sessionId: string): Promise<Result> {
  const me = await requireRole("student");
  if (!z.uuid().safeParse(sessionId).success) return { ok: false, message: "Unknown interview." };
  const supabase = await createClient();
  const { data: began } = await supabase.rpc("begin_interview_scoring", { p_session: sessionId });
  if (!began) return { ok: false, message: "This interview has already been scored." };

  const { data: s } = await supabase.from("interview_session").select("topic_id").eq("id", sessionId).single();
  const bundle = topicById(s?.topic_id ?? "");
  if (!bundle) return { ok: false, message: "This interview's topic is no longer available." };
  const { data: rows } = await supabase.from("interview_turn").select(TURN_COLUMNS).eq("session_id", sessionId).order("seq");

  try {
    const report = await evaluateInterview({ profileId: me.profileId, sessionId, bundle, turns: (rows ?? []) as unknown as StoredTurn[] });
    const { error } = await supabase.rpc("save_interview_report", {
      p_session: sessionId,
      p_state: report.scored ? "scored" : "unscored",
      p_percent: report.score?.percent ?? null,
      p_band: report.score?.band.label ?? null,
      p_report: report,
    } as never);
    if (error) return { ok: false, message: "The report couldn't be saved. Press \"Try scoring again\"." };
  } catch (e) {
    return { ok: false, message: e instanceof AiUnavailable ? e.message : "Scoring failed. Press \"Try scoring again\" in a minute." };
  }
  revalidatePath(`/interview/${sessionId}`);
  revalidatePath("/student/interview");
  return { ok: true };
}

export async function retryScoring(_: Result | null, form: FormData): Promise<Result> {
  const id = String(form.get("session") ?? "");
  const r = await finishInterview(id);
  if (r.ok) redirect(`/interview/${id}`);
  return r;
}

const Grant = z.object({
  student: z.uuid(),
  kind: z.enum(["english", "technical"]),
  reason: z.string().trim().min(3, "Give a short reason (at least 3 characters).").max(300),
});

export async function grantAttempt(_: Result | null, form: FormData): Promise<Result> {
  await requireRole("teacher", "ops", "super_admin", "placement");
  const p = Grant.safeParse({ student: form.get("student"), kind: form.get("kind") ?? "english", reason: form.get("reason") });
  if (!p.success) return { ok: false, message: p.error.issues[0]?.message };
  const supabase = await createClient();
  const { error } = await supabase.rpc("grant_interview_attempt", { p_student: p.data.student, p_kind: p.data.kind, p_reason: p.data.reason });
  if (error) return { ok: false, message: error.code === "42501" ? "You can only grant attempts to your own students." : "That couldn't be saved." };
  revalidatePath("/batch", "layout");
  return { ok: true, message: "One more attempt granted. The student has been told." };
}

const Technical = z.object({
  student: z.uuid(),
  percent: z.coerce.number().int().min(0, "Score must be 0–100.").max(100, "Score must be 0–100."),
  band: z.string().trim().max(60).optional(),
  notes: z.string().trim().max(20000, "Keep the notes under 20,000 characters.").optional(),
  taken_on: z.iso.date("Pick the interview date.").optional().or(z.literal("")),
});

export async function recordTechnical(_: Result | null, form: FormData): Promise<Result> {
  await requireRole("teacher", "ops", "super_admin", "placement");
  const p = Technical.safeParse(Object.fromEntries(form));
  if (!p.success) return { ok: false, message: p.error.issues[0]?.message };
  const supabase = await createClient();
  const { error } = await supabase.rpc("record_technical_result", {
    p_student: p.data.student, p_percent: p.data.percent, p_band: p.data.band || null,
    p_notes: p.data.notes || null, p_taken_on: p.data.taken_on || null,
  } as never);
  if (error) return { ok: false, message: error.code === "42501" ? "You can only record results for your own students." : "That couldn't be saved." };
  revalidatePath("/batch", "layout");
  return { ok: true, message: "Technical result saved." };
}
