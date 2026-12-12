import { monthlyBudgetUsd } from "@/lib/money";
/**
 * Voice for the English mock interview, on the server. Adapted from NayiDisha's
 * `src/modules/conversation/voice.ts`: Sarvam when SARVAM_API_KEY is set, the
 * browser's own speech otherwise. Only the student whose interview it is can
 * use it; audio is never stored; each call is logged to ai_usage (job
 * "interview_voice") so it counts toward the monthly AI budget and a daily cap.
 */
import { getMe } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { getSetting } from "@/lib/data";
import { sarvamConfigured, textToSpeechFast, TTS_MODEL } from "@/lib/sarvam";

export type VoiceCaps = { server: boolean; notice: string };

export function voiceCaps(): VoiceCaps {
  const server = sarvamConfigured();
  return {
    server,
    notice: server
      ? "When you speak, your recording is sent to Sarvam AI (an Indian company) to be turned into text. It is not stored by TQC or Sarvam's interview service."
      : "When you speak, your browser turns your speech into text using its own speech service (Google or Microsoft in Chrome and Edge). TQC does not record your voice.",
  };
}

export class VoiceError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

/** The signed-in student's own interview session, or a VoiceError. */
export async function ownSession(sessionId: string, needActive: boolean) {
  if (!/^[0-9a-f-]{36}$/i.test(sessionId)) throw new VoiceError(404, "NOT_FOUND", "No such interview.");
  const me = await getMe();
  if (!me || me === "uninvited") throw new VoiceError(401, "SIGNED_OUT", "Please sign in again.");
  const supabase = await createClient();
  const { data: s } = await supabase.from("interview_session").select("id, student_id, state").eq("id", sessionId).maybeSingle();
  if (!s || s.student_id !== me.profileId) throw new VoiceError(404, "NOT_FOUND", "No such interview.");
  if (needActive && s.state !== "active") throw new VoiceError(409, "NOT_ACTIVE", "This interview has ended.");
  return { me, supabase, session: s };
}

export async function checkVoiceCap() {
  if (!sarvamConfigured()) throw new VoiceError(503, "VOICE_UNAVAILABLE", "Server voice is not set up; the browser voice is used instead.");
  const supabase = await createClient();
  const [cap, monthCap, spend, today] = await Promise.all([
    getSetting<number>("interview.voice_daily_cap", 200),
    monthlyBudgetUsd(),
    supabase.rpc("ai_month_spend_usd"),
    supabase.rpc("my_ai_calls_today", { p_job: "interview_voice" }),
  ]);
  if (Number(spend.data ?? 0) >= monthCap) throw new VoiceError(429, "BUDGET", "The voice service has reached this month's budget. Type your answers instead.");
  if ((today.data ?? 0) >= cap) throw new VoiceError(429, "DAILY_CAP", "You've used today's voice allowance. Type your answers instead; it resets at midnight.");
}

export async function logVoice(row: { profileId: string; sessionId: string; model: string; audioMs?: number; characters?: number; latencyMs: number; status: string }) {
  const supabase = await createClient();
  const { error } = await supabase.from("ai_usage").insert({
    profile_id: row.profileId, session_ref: row.sessionId, job: "interview_voice", provider: "sarvam", model: row.model,
    prompt_version: "voice-v1", audio_ms: row.audioMs ?? 0, characters: row.characters ?? 0, latency_ms: row.latencyMs, status: row.status,
  });
  if (error) console.error("ai_usage insert failed", { code: error.code, job: "interview_voice" });
}

/**
 * Maya's line in Sarvam's voice, for the reply a student is waiting on. Never
 * throws: null means "no server voice", and the screen falls back to fetching
 * it again or to the browser voice. `allowed` is the cap check, started early.
 */
export async function speakReply(args: { profileId: string; sessionId: string; text: string; allowed: Promise<boolean> }): Promise<string | null> {
  if (!(await args.allowed)) return null;
  const started = Date.now();
  try {
    const { wavBase64, characters } = await textToSpeechFast(args.text);
    await logVoice({ profileId: args.profileId, sessionId: args.sessionId, model: TTS_MODEL(), characters, latencyMs: Date.now() - started, status: "ok" });
    return wavBase64;
  } catch (e) {
    console.error("interview voice failed", { error: e instanceof Error ? e.message : "unknown" });
    await logVoice({ profileId: args.profileId, sessionId: args.sessionId, model: TTS_MODEL(), latencyMs: Date.now() - started, status: "error:tts" });
    return null;
  }
}

export function voiceErrorResponse(e: unknown) {
  if (e instanceof VoiceError) return Response.json({ code: e.code, message: e.message }, { status: e.status });
  console.error("interview voice failed", { error: e instanceof Error ? e.message : "unknown" });
  return Response.json({ code: "FAILED", message: "The voice service didn't answer. Try again, or type instead." }, { status: 502 });
}
