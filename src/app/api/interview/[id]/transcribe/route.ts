import { MAX_AUDIO_BYTES, speechToText, STT_MODEL } from "@/lib/sarvam";
import { checkVoiceCap, logVoice, ownSession, VoiceError, voiceErrorResponse } from "@/lib/interview/voice";

/** One recorded piece of a spoken answer in, its text out. The audio is not kept. */
export async function POST(req: Request, ctx: RouteContext<"/api/interview/[id]/transcribe">) {
  const { id } = await ctx.params;
  let profileId = "";
  const started = Date.now();
  try {
    const { me } = await ownSession(id, true);
    profileId = me.profileId;
    await checkVoiceCap();
    const audio = (await req.formData()).get("audio");
    if (!(audio instanceof Blob) || !audio.size) throw new VoiceError(400, "NO_AUDIO", "No recording was received.");
    if (audio.size > MAX_AUDIO_BYTES) throw new VoiceError(422, "TOO_LONG", "That recording is too long.");
    const { transcript, audioMs } = await speechToText(audio);
    await logVoice({ profileId, sessionId: id, model: STT_MODEL(), audioMs, latencyMs: Date.now() - started, status: "ok" });
    return Response.json({ transcript, provider: `sarvam:${STT_MODEL()}` });
  } catch (e) {
    if (profileId && !(e instanceof VoiceError)) await logVoice({ profileId, sessionId: id, model: STT_MODEL(), latencyMs: Date.now() - started, status: "error:stt" });
    return voiceErrorResponse(e);
  }
}
