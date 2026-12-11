/**
 * Records one spoken answer for Sarvam speech-to-text. Adapted from NayiDisha's
 * `useVoice` (src/app/roleplay/s/[id]/voice.tsx, origin/main 356ab63):
 * - a pause after speaking ends the answer by itself (hands-free);
 * - Sarvam takes at most 30 seconds a recording, so a long answer is cut into
 *   pieces at a pause (or at 27 s), each sent while the student keeps talking;
 * - each piece is turned into 16 kHz mono WAV first, Sarvam's recommended format;
 * - a piece with no speech in it is never sent (a recogniser given room noise
 *   can invent sentences).
 * Nothing is stored on the device or the server.
 */

const SEGMENT_MIN_MS = 18_000;
const SEGMENT_MAX_MS = 27_000;
const MAX_ANSWER_MS = 300_000;
const SPEECH_RMS = 0.02;
const CUT_QUIET_MS = 350;
const MIN_SPEECH_MS = 300;
const TICK_MS = 100;

export type AnswerResult = { text: string; heard: boolean; failed: boolean; provider: string };

type Opts = {
  sessionId: string;
  silenceMs: number;
  noSpeechMs: number;
  /** Called on each moment of speech, so the screen can time the answer. */
  onSpeech?: () => void;
  /** Text of the pieces transcribed so far, while the student is still talking. */
  onPartial?: (text: string) => void;
  /** The microphone has closed; the last pieces are still being turned into text. */
  onStopped?: () => void;
};

/** Browsers record WebM/Opus or MP4; decode and resample to 16 kHz mono 16-bit WAV. Null for a recording too short to hold speech. */
async function toWav16kMono(blob: Blob): Promise<Blob | null> {
  const W = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const Ctx = W.AudioContext ?? W.webkitAudioContext!;
  const ctx = new Ctx();
  let decoded: AudioBuffer;
  try { decoded = await ctx.decodeAudioData(await blob.arrayBuffer()); } finally { void ctx.close?.(); }
  if (decoded.duration < 0.3) return null;
  const rate = 16000;
  const off = new OfflineAudioContext(1, Math.ceil(Math.min(decoded.duration, 30) * rate), rate);
  const src = off.createBufferSource(); src.buffer = decoded; src.connect(off.destination); src.start();
  const pcm = (await off.startRendering()).getChannelData(0);
  const out = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const str = (o: number, t: string) => { for (let i = 0; i < t.length; i++) out.setUint8(o + i, t.charCodeAt(i)); };
  str(0, "RIFF"); out.setUint32(4, 36 + pcm.length * 2, true); str(8, "WAVE"); str(12, "fmt ");
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true); out.setUint32(24, rate, true);
  out.setUint32(28, rate * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true); str(36, "data"); out.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) { const v = Math.max(-1, Math.min(1, pcm[i])); out.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true); }
  return new Blob([out.buffer], { type: "audio/wav" });
}

export function serverRecordingSupported() {
  return typeof window !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined";
}

/**
 * Starts recording. `done` resolves once the student has stopped (by pausing,
 * by pressing "Done speaking", or by saying nothing) and every piece is back.
 * Rejects only if the microphone can't be opened.
 */
export async function recordAnswer(opts: Opts): Promise<{ stop: () => void; cancel: () => void; done: Promise<AnswerResult> }> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const W = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const Ctx = W.AudioContext ?? W.webkitAudioContext;
  const actx = Ctx ? new Ctx() : null;
  const analyser = actx?.createAnalyser() ?? null;
  if (actx && analyser) { analyser.fftSize = 1024; actx.createMediaStreamSource(stream).connect(analyser); }
  const samples = new Float32Array(1024);
  const level = () => {
    if (!analyser) return 1;   // can't measure: treat as speech, and rely on the button and the time limit
    analyser.getFloatTimeDomainData(samples);
    let sum = 0; for (const v of samples) sum += v * v;
    return Math.sqrt(sum / samples.length);
  };

  let provider = "sarvam";
  const pieces: Promise<string | null>[] = [];
  const texts: (string | null | undefined)[] = [];
  const showPartial = () => opts.onPartial?.(texts.filter((t): t is string => !!t).join(" "));

  const transcribe = async (blob: Blob): Promise<string | null> => {
    let wav: Blob | null = blob;
    try { wav = await toWav16kMono(blob); } catch { /* can't decode its own recording: send it as recorded */ }
    if (!wav) return "";
    const form = new FormData();
    form.append("audio", wav, wav === blob ? "answer.webm" : "answer.wav");
    try {
      const res = await fetch(`/api/interview/${opts.sessionId}/transcribe`, { method: "POST", body: form });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.provider) provider = String(data.provider);
      return res.ok ? String(data.transcript ?? "").trim() : null;
    } catch { return null; }
  };

  let current: MediaRecorder | null = null;
  let pieceStart = Date.now();
  let pieceVoicedMs = 0;
  let finishing = false;
  let cancelled = false;
  let heardAny = false;
  let lastVoice = 0;
  let quietSince: number | null = null;
  const began = Date.now();
  let resolveDone!: (r: AnswerResult) => void;
  const done = new Promise<AnswerResult>((r) => { resolveDone = r; });
  let timer: ReturnType<typeof setInterval> | null = null;

  const finish = async () => {
    if (timer) clearInterval(timer);
    stream.getTracks().forEach((t) => t.stop());
    void actx?.close?.();
    opts.onStopped?.();
    if (cancelled) { resolveDone({ text: "", heard: false, failed: false, provider }); return; }
    const all = await Promise.all(pieces);
    const failed = all.some((t) => t === null);
    resolveDone({ text: all.filter(Boolean).join(" ").trim(), heard: heardAny, failed, provider });
  };

  const startPiece = () => {
    const mr = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    const index = pieces.length;
    let resolvePiece!: (t: string | null) => void;
    pieces.push(new Promise((r) => { resolvePiece = r; }));
    mr.onstop = () => {
      const voiced = pieceVoicedMs; pieceVoicedMs = 0;
      const blob = new Blob(chunks, { type: mr.mimeType || "audio/webm" });
      (cancelled || voiced < MIN_SPEECH_MS ? Promise.resolve("") : transcribe(blob)).then((t) => {
        texts[index] = t; resolvePiece(t); if (!finishing) showPartial();
      });
      if (!finishing) startPiece(); else void finish();
    };
    current = mr; pieceStart = Date.now(); mr.start();
  };

  const stopNow = () => {
    if (finishing) return;
    finishing = true;
    if (current?.state === "recording") current.stop(); else void finish();
  };

  startPiece();
  timer = setInterval(() => {
    if (finishing || current?.state !== "recording") return;
    const now = Date.now();
    const lvl = level();
    if (lvl >= SPEECH_RMS) { heardAny = true; lastVoice = now; pieceVoicedMs += TICK_MS; quietSince = null; opts.onSpeech?.(); }
    else quietSince ??= now;
    if (now - began >= MAX_ANSWER_MS) return stopNow();
    if (heardAny && now - lastVoice >= opts.silenceMs) return stopNow();
    if (!heardAny && now - began >= opts.noSpeechMs) return stopNow();
    // Roll over to a new piece at a short pause, or before Sarvam's 30-second limit.
    const age = now - pieceStart;
    if (age >= SEGMENT_MAX_MS || (age >= SEGMENT_MIN_MS && quietSince !== null && now - quietSince >= CUT_QUIET_MS)) { quietSince = null; current.stop(); }
  }, TICK_MS);

  return { stop: stopNow, cancel: () => { cancelled = true; stopNow(); }, done };
}
