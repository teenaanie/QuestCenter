import { textToSpeechFast, TTS_MODEL } from "@/lib/sarvam";
import { checkVoiceCap, logVoice, ownSession, VoiceError, voiceErrorResponse } from "@/lib/interview/voice";

/** Maya's saved question, read aloud by Sarvam. Only her own lines in this interview can be spoken. */
export async function POST(req: Request, ctx: RouteContext<"/api/interview/[id]/speech">) {
  const { id } = await ctx.params;
  let profileId = "";
  const started = Date.now();
  try {
    const { me, supabase } = await ownSession(id, false);
    profileId = me.profileId;
    const body = await req.json().catch(() => ({}));
    const turnId = String(body?.turn_id ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(turnId)) throw new VoiceError(404, "NOT_FOUND", "No such question.");
    // The cap check and the lookup of the question run side by side.
    const [{ data: t }] = await Promise.all([
      supabase.from("interview_turn").select("text").eq("id", turnId).eq("session_id", id).eq("speaker", "partner").maybeSingle(),
      checkVoiceCap(),
    ]);
    if (!t) throw new VoiceError(404, "NOT_FOUND", "No such question.");
    const { wavBase64, characters } = await textToSpeechFast(t.text);
    await logVoice({ profileId, sessionId: id, model: TTS_MODEL(), characters, latencyMs: Date.now() - started, status: "ok" });
    return Response.json({ audio_base64: wavBase64, format: "wav" });
  } catch (e) {
    if (profileId && !(e instanceof VoiceError)) await logVoice({ profileId, sessionId: id, model: TTS_MODEL(), latencyMs: Date.now() - started, status: "error:tts" });
    return voiceErrorResponse(e);
  }
}
