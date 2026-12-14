/**
 * Sarvam AI speech for the English mock interview: speech-to-text (Saaras) and
 * read-aloud (Bulbul). Copied from NayiDisha's `src/modules/adapters/sarvam.ts`
 * (origin/main 356ab63), keeping only speech, with its usage meter swapped for
 * TheQuestConnect's ai_usage log (done by the caller).
 *
 * Optional: without SARVAM_API_KEY the interview uses the browser's own speech
 * recognition and voice. Model ids and the base URL can be changed by env, so a
 * Sarvam rename is a setting change, not a code change. Audio is never stored.
 */

/** Read each time, so a test can point the adapter at a local stand-in server. */
const base = () => process.env.SARVAM_API_URL || "https://api.sarvam.ai";
const headers = () => ({ "api-subscription-key": process.env.SARVAM_API_KEY ?? "" });

export const sarvamConfigured = () => !!process.env.SARVAM_API_KEY;

export const STT_MODEL = () => process.env.SARVAM_STT_MODEL || "saaras:v3";
export const TTS_MODEL = () => process.env.SARVAM_TTS_MODEL || "bulbul:v3";
/** Maya is a woman; `ishita` is the female bulbul:v3 voice NayiDisha chose after listening. */
const TTS_SPEAKER = () => process.env.SARVAM_TTS_SPEAKER || (TTS_MODEL() === "bulbul:v3" ? "ishita" : "anushka");
/** NayiDisha's owner found 1.0 too fast for learners (11 Dec 2026); 0.85 is their setting. */
const TTS_PACE = () => { const n = Number(process.env.SARVAM_TTS_PACE); return Number.isFinite(n) && n >= 0.5 && n <= 1.5 ? n : 0.85; };
const TTS_MAX_CHARS = 2500;
/** Sarvam's real-time speech-to-text takes at most 30 seconds per recording. */
export const MAX_AUDIO_BYTES = 1_500_000;

/** Sarvam's error code only (never its message, which may echo what the student said), for logs. */
async function failure(what: string, res: Response): Promise<Error> {
  let code = "";
  try { const c = (await res.json())?.error?.code; if (typeof c === "string" && /^[a-z0-9_]{1,60}$/i.test(c)) code = ` ${c}`; } catch { /* not JSON */ }
  return new Error(`Sarvam ${what} returned HTTP ${res.status}${code}`);
}

/** Length of a 16-bit PCM WAV in milliseconds, from its header; 0 if it isn't one. */
export function wavMs(buf: Uint8Array): number {
  const b = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
  if (b.length < 44 || b.toString("ascii", 0, 4) !== "RIFF" || b.toString("ascii", 8, 12) !== "WAVE") return 0;
  const byteRate = b.readUInt32LE(28);
  return byteRate ? Math.round(((b.length - 44) / byteRate) * 1000) : 0;
}

export async function speechToText(audio: Blob): Promise<{ transcript: string; audioMs: number }> {
  const bytes = new Uint8Array(await audio.arrayBuffer());
  const form = new FormData();
  form.append("file", audio, /wav/.test(audio.type) ? "answer.wav" : /mp4|m4a/.test(audio.type) ? "answer.m4a" : /ogg/.test(audio.type) ? "answer.ogg" : "answer.webm");
  form.append("model", STT_MODEL());
  if (STT_MODEL() === "saaras:v3") form.append("mode", "transcribe");
  form.append("language_code", "en-IN");
  const res = await fetch(`${base()}/speech-to-text`, { method: "POST", headers: headers(), body: form, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw await failure("speech-to-text", res);
  const body = await res.json();
  // A browser that can't make a WAV sends its own format; bill it as 30 seconds, the most Sarvam takes.
  return { transcript: String(body?.transcript ?? "").trim(), audioMs: wavMs(bytes) || 30_000 };
}

/** Returns a base64 WAV of `text` read aloud, and how many characters were billed. */
export async function textToSpeech(text: string): Promise<{ wavBase64: string; characters: number }> {
  const input = text.slice(0, TTS_MAX_CHARS);
  const pace = TTS_PACE();
  const res = await fetch(`${base()}/text-to-speech`, {
    method: "POST",
    headers: { ...headers(), "content-type": "application/json" },
    body: JSON.stringify({ text: input, language_code: "en-IN", speaker: TTS_SPEAKER(), model: TTS_MODEL(), ...(pace !== 1 ? { pace } : {}) }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw await failure("text-to-speech", res);
  const body = await res.json();
  // Longer text comes back in several pieces; playing only the first cut Maya off after one sentence (NayiDisha).
  const pieces: string[] = Array.isArray(body?.audios) ? body.audios.filter((x: unknown): x is string => typeof x === "string" && x.length > 0) : [];
  if (!pieces.length) throw new Error("Sarvam text-to-speech returned no audio");
  return { wavBase64: pieces.length === 1 ? pieces[0] : joinWavs(pieces), characters: input.length };
}

/**
 * Splits a reply into at most `parts` pieces at sentence ends, so each can be
 * voiced at the same time. Short text stays whole (one request is quicker).
 */
export function splitForSpeech(text: string, parts = 3, minChars = 120): string[] {
  const t = text.trim();
  if (t.length < minChars) return [t];
  const sentences = t.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g)?.map((x) => x.trim()).filter(Boolean) ?? [t];
  if (sentences.length <= 1) return [t];
  const target = t.length / Math.min(parts, sentences.length);
  const out: string[] = [];
  let cur = "";
  for (const s of sentences) {
    if (cur && cur.length + s.length / 2 > target && out.length < parts - 1) { out.push(cur); cur = s; }
    else cur = cur ? `${cur} ${s}` : s;
  }
  if (cur) out.push(cur);
  return out;
}

/** Reads `text` aloud with its sentences voiced in parallel, joined into one WAV in order. */
export async function textToSpeechFast(text: string): Promise<{ wavBase64: string; characters: number }> {
  const pieces = splitForSpeech(text.slice(0, TTS_MAX_CHARS));
  if (pieces.length === 1) return textToSpeech(pieces[0]);
  const done = await Promise.all(pieces.map((p) => textToSpeech(p)));
  return { wavBase64: joinWavs(done.map((d) => d.wavBase64)), characters: done.reduce((n, d) => n + d.characters, 0) };
}

/** Joins base64 WAV files that share a format into one. Falls back to the first if they can't be read. */
export function joinWavs(pieces: string[]): string {
  try {
    const parsed = pieces.map((b64) => {
      const buf = Buffer.from(b64, "base64");
      if (buf.length < 12 || buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") throw new Error("not a wav");
      let pos = 12, fmt: Buffer | null = null, data: Buffer | null = null;
      while (pos + 8 <= buf.length) {
        const id = buf.toString("ascii", pos, pos + 4); let size = buf.readUInt32LE(pos + 4);
        const start = pos + 8;
        if (start + size > buf.length || size === 0xffffffff) size = buf.length - start;   // streamed files can carry an unset length
        if (id === "fmt ") fmt = buf.subarray(start, start + size);
        if (id === "data") { data = buf.subarray(start, start + size); break; }
        pos = start + size + (size % 2);
      }
      if (!fmt || !data) throw new Error("no fmt or data");
      return { fmt, data };
    });
    if (parsed.some((x) => !x.fmt.equals(parsed[0].fmt))) throw new Error("formats differ");
    const pcm = Buffer.concat(parsed.map((x) => x.data));
    const head = Buffer.alloc(12 + 8 + parsed[0].fmt.length + 8);
    head.write("RIFF", 0, "ascii"); head.writeUInt32LE(head.length - 8 + pcm.length, 4); head.write("WAVE", 8, "ascii");
    head.write("fmt ", 12, "ascii"); head.writeUInt32LE(parsed[0].fmt.length, 16); parsed[0].fmt.copy(head, 20);
    const d = 20 + parsed[0].fmt.length; head.write("data", d, "ascii"); head.writeUInt32LE(pcm.length, d + 4);
    return Buffer.concat([head, pcm]).toString("base64");
  } catch { return pieces[0]; }
}
