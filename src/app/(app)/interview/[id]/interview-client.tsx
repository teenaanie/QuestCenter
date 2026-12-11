"use client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { finishInterview, flagTurn, sendTurn, type TurnView } from "../actions";
import type { VoiceCaps } from "@/lib/interview/voice";
import { recordAnswer, serverRecordingSupported } from "./server-recorder";

/**
 * The live interview. Adapted from NayiDisha's conversation screen: the partner
 * speaks, the microphone opens, a pause of about two seconds sends the answer.
 * Voice: Sarvam on the server when it is set up (better with Indian accents),
 * otherwise the browser's own speech services. No audio is stored by TQC;
 * typing always works instead.
 */

const SILENCE_MS = 2000;
const NO_SPEECH_MS = 10_000;
const MIN_ANSWERS = 4;

type Timing = { delay_ms: number; speak_ms: number | null };
type Rec = {
  lang: string; continuous: boolean; interimResults: boolean;
  start(): void; stop(): void; abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null;
};

const noSubscribe = () => () => {};
const clock = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

function recogniser(): Rec | null {
  if (typeof window === "undefined") return null;
  const W = window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec };
  const C = W.SpeechRecognition ?? W.webkitSpeechRecognition;
  return C ? new C() : null;
}

export function InterviewClient(props: {
  sessionId: string; partnerName: string; topicTitle: string; brief: string;
  initialTurns: TurnView[]; remainingMs: number; over: boolean; voice: VoiceCaps;
}) {
  const server = props.voice.server;
  const router = useRouter();
  const [turns, setTurns] = useState(props.initialTurns);
  const [started, setStarted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [live, setLive] = useState("");
  const [typed, setTyped] = useState("");
  // Whether this browser can recognise speech; false on the server.
  const voiceOk = useSyncExternalStore(noSubscribe, () => (server ? serverRecordingSupported() : recogniser() !== null), () => false);
  const [chosenMode, setMode] = useState<"voice" | "text">("voice");
  const mode = voiceOk ? chosenMode : "text";
  const [readAloud, setReadAloud] = useState(true);
  const [over, setOver] = useState(props.over);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [retry, setRetry] = useState<{ id: string; text: string; inputMode: "voice" | "text"; timing?: Timing } | null>(null);
  const [finishing, setFinishing] = useState(false);
  const [confirmFinish, setConfirmFinish] = useState(false);
  const [endsAt, setEndsAt] = useState(0);
  const [now, setNow] = useState(0);

  const rec = useRef<Rec | null>(null);
  const recording = useRef<{ stop: () => void; cancel: () => void } | null>(null);
  // One player for every reply: a phone lets a player that a tap started keep playing, but blocks a new one made later.
  const player = useRef<HTMLAudioElement | null>(null);
  // Maya's lines already voiced by Sarvam, by turn: the next question is ready before it is needed, and "Hear again" is instant.
  const voiced = useRef(new Map<string, Promise<string | null>>());
  const heard = useRef("");
  const silence = useRef<ReturnType<typeof setTimeout> | null>(null);
  const noSpeech = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handoverAt = useRef<number | null>(null);
  const firstWordAt = useRef<number | null>(null);
  const lastWordAt = useRef<number | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const state = useRef({ busy, over, mode, readAloud, started });
  state.current = { busy, over, mode, readAloud, started };

  // The countdown: the server says how long is left; this device counts it down.
  useEffect(() => {
    const tick = () => { const t = Date.now(); setNow(t); setEndsAt((e) => e || t + props.remainingMs); };
    const first = setTimeout(tick, 0);
    const every = setInterval(tick, 1000);
    return () => { clearTimeout(first); clearInterval(every); };
  }, [props.remainingMs]);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [turns.length, live]);

  const clearTimers = () => {
    if (silence.current) clearTimeout(silence.current);
    if (noSpeech.current) clearTimeout(noSpeech.current);
    silence.current = null; noSpeech.current = null;
  };

  const stopListening = useCallback(() => {
    clearTimers();
    rec.current?.stop();
    recording.current?.stop();
  }, []);

  const browserSay = useCallback((text: string) => new Promise<void>((resolve) => {
    const synth = typeof window !== "undefined" ? window.speechSynthesis : null;
    if (!synth) return resolve();
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-IN"; u.rate = 0.9;
    const voice = synth.getVoices().find((v) => v.lang === "en-IN") ?? synth.getVoices().find((v) => v.lang.startsWith("en"));
    if (voice) u.voice = voice;
    // Some phones never fire "end": give up after a generous time.
    const guard = setTimeout(resolve, 2500 + text.length * 90);
    u.onend = () => { clearTimeout(guard); resolve(); };
    u.onerror = () => { clearTimeout(guard); resolve(); };
    synth.speak(u);
  }), []);

  /** Sarvam's voice for one of Maya's lines: the one already prepared, or asked for now. Null if it can't be had. */
  const voiceFor = useCallback((turnId: string) => {
    let p = voiced.current.get(turnId);
    if (!p) {
      p = fetch(`/api/interview/${props.sessionId}/speech`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ turn_id: turnId }),
      }).then(async (res) => (res.ok ? String((await res.json()).audio_base64 ?? "") || null : null)).catch(() => null);
      voiced.current.set(turnId, p);
      // A failure isn't kept, so a later "Hear again" asks again.
      void p.then((a) => { if (!a) voiced.current.delete(turnId); });
    }
    return p;
  }, [props.sessionId]);

  // Prepare the question on screen while the student reads it, so Maya speaks as soon as they press Start.
  useEffect(() => {
    if (!server || props.over) return;
    const last = [...props.initialTurns].reverse().find((t) => t.speaker === "partner");
    if (last) void voiceFor(last.id);
  }, [server, props.over, props.initialTurns, voiceFor]);

  /** Maya's line read aloud: Sarvam's voice when set up, the browser's otherwise (and if Sarvam fails). */
  const say = useCallback(async (t: { id: string; text: string }, onRequest = false) => {
    if (!state.current.readAloud && !onRequest) return;
    if (server && !t.id.startsWith("local-")) {
      try {
        const audio_base64 = await voiceFor(t.id);
        if (audio_base64) {
          const a = (player.current ??= new Audio());
          a.src = `data:audio/wav;base64,${audio_base64}`;
          const played = await new Promise<"played" | "blocked">((resolve) => {
            const guard = setTimeout(() => resolve("played"), 4000 + t.text.length * 110);
            a.onended = () => { clearTimeout(guard); resolve("played"); };
            a.onerror = () => { clearTimeout(guard); resolve("blocked"); };
            a.play().catch(() => { clearTimeout(guard); resolve("blocked"); });
          });
          if (played === "played") { setAudioBlocked(false); return; }
          // The phone refused to play: the question is on screen, and a button plays it from a tap.
          setAudioBlocked(true); return;
        }
      } catch { /* fall back to the browser voice */ }
    }
    await browserSay(t.text);
  }, [server, voiceFor, browserSay]);

  const submit = useCallback(async (text: string, inputMode: "voice" | "text", timing?: Timing, reuseId?: string) => {
    const clean = text.trim();
    if (!clean || state.current.busy) return;
    const id = reuseId ?? crypto.randomUUID();
    setBusy(true); setError(""); setNotice(""); setRetry(null);
    const temp: TurnView = { id: `local-${id}`, seq: -1, speaker: "learner", text: clean, input_mode: inputMode, disputed: false };
    setTurns((x) => [...x.filter((t) => t.id !== temp.id), temp]);
    let reply: TurnView | null = null;
    try {
      const r = await sendTurn({ sessionId: props.sessionId, clientId: id, text: clean, inputMode, timing, voice: server && state.current.readAloud });
      if (!r.ok) {
        setTurns((x) => x.filter((t) => t.id !== temp.id));
        if (r.code === "NOT_ACTIVE") { router.refresh(); return; }
        if (r.code === "TIME_UP" || r.code === "TOO_MANY") { setOver(true); setError(r.message); return; }
        setRetry({ id, text: clean, inputMode, timing }); setError(r.message); return;
      }
      setTurns((x) => [...x.filter((t) => t.id !== temp.id), r.learner, ...(r.partner ? [r.partner] : [])]);
      setEndsAt(Date.now() + r.remainingMs);
      if (r.over) setOver(true);
      if (r.note) setNotice(r.note);
      reply = r.partner;
      if (r.partner && r.audio) voiced.current.set(r.partner.id, Promise.resolve(r.audio));
    } catch {
      setTurns((x) => x.filter((t) => t.id !== temp.id));
      setRetry({ id, text: clean, inputMode, timing });
      setError("Could not send. Check your connection, then send it again.");
    } finally {
      setBusy(false);
    }
    if (reply) await speakThenListen(reply);
    // speakThenListen is defined below and stable; listing it would loop the hooks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.sessionId, router]);

  const listenServer = useCallback(async () => {
    setLive(""); setNotice("");
    let handle;
    try {
      handle = await recordAnswer({
        sessionId: props.sessionId, silenceMs: SILENCE_MS, noSpeechMs: NO_SPEECH_MS,
        onSpeech: () => { const t = Date.now(); if (firstWordAt.current === null) firstWordAt.current = t; lastWordAt.current = t; },
        onPartial: (text) => setLive(text),
        onStopped: () => { setListening(false); setTranscribing(true); },
      });
    } catch {
      setMode("text");
      setNotice("The microphone is blocked in this browser, so type your answers instead.");
      return;
    }
    recording.current = handle;
    setListening(true);
    const result = await handle.done.finally(() => { recording.current = null; setListening(false); setTranscribing(false); });
    setLive("");
    const timing = handoverAt.current !== null && firstWordAt.current !== null
      ? { delay_ms: Math.max(0, firstWordAt.current - handoverAt.current), speak_ms: lastWordAt.current && lastWordAt.current > firstWordAt.current ? lastWordAt.current - firstWordAt.current : null }
      : undefined;
    handoverAt.current = null; firstWordAt.current = null; lastWordAt.current = null;
    if (!result.heard) { setNotice("I didn't hear anything. Press \"Speak\" when you're ready, or type instead."); return; }
    if (!result.text) {
      setNotice(result.failed ? "Your answer couldn't be turned into text. Press \"Speak\" to try again, or type instead." : "I couldn't make out any words. Press \"Speak\" to try again.");
      return;
    }
    if (result.failed) setNotice("Part of your answer couldn't be turned into text. If something is missing, mark it \"not what I said\".");
    void submit(result.text, "voice", timing);
  }, [props.sessionId, submit]);

  const listen = useCallback(() => {
    if (state.current.busy || state.current.over) return;
    if (server) { void listenServer(); return; }
    const r = recogniser();
    if (!r) { setMode("text"); return; }
    rec.current = r;
    heard.current = "";
    setLive(""); setNotice("");
    r.lang = "en-IN"; r.continuous = true; r.interimResults = true;
    r.onresult = (e) => {
      let text = "";
      for (let i = 0; i < e.results.length; i++) text += e.results[i][0].transcript;
      heard.current = text;
      setLive(text);
      const t = Date.now();
      if (firstWordAt.current === null) firstWordAt.current = t;
      lastWordAt.current = t;
      if (noSpeech.current) { clearTimeout(noSpeech.current); noSpeech.current = null; }
      if (silence.current) clearTimeout(silence.current);
      silence.current = setTimeout(() => r.stop(), SILENCE_MS);
    };
    r.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        setMode("text");
        setNotice("The microphone is blocked in this browser, so type your answers instead.");
      }
    };
    r.onend = () => {
      clearTimers();
      setListening(false);
      const text = heard.current.trim();
      setLive("");
      if (!text) return;
      const timing = handoverAt.current !== null && firstWordAt.current !== null
        ? { delay_ms: Math.max(0, firstWordAt.current - handoverAt.current), speak_ms: lastWordAt.current && lastWordAt.current > firstWordAt.current ? lastWordAt.current - firstWordAt.current : null }
        : undefined;
      handoverAt.current = null; firstWordAt.current = null; lastWordAt.current = null;
      void submit(text, "voice", timing);
    };
    noSpeech.current = setTimeout(() => {
      if (!heard.current.trim()) { r.abort(); setNotice("I didn't hear anything. Press \"Speak\" when you're ready, or type instead."); }
    }, NO_SPEECH_MS);
    try { r.start(); setListening(true); } catch { setListening(false); }
  }, [submit, server, listenServer]);

  async function speakThenListen(t: { id: string; text: string }) {
    setSpeaking(true);
    try { await say(t); } finally { setSpeaking(false); }
    handoverAt.current = Date.now(); firstWordAt.current = null; lastWordAt.current = null;
    if (state.current.mode === "voice" && !state.current.over) listen();
  }

  const begin = async () => {
    // Unlock audio from the tap itself, so a phone lets later replies play.
    window.speechSynthesis?.speak(new SpeechSynthesisUtterance(""));
    if (server) {
      const a = (player.current ??= new Audio());
      // A moment of silence, played from the tap itself.
      a.src = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=";
      a.play().catch(() => {});
    }
    setStarted(true);
    const last = [...turns].reverse().find((t) => t.speaker === "partner");
    if (last) await speakThenListen(last);
  };

  const answers = turns.filter((t) => t.speaker === "learner" && !t.id.startsWith("local-")).length;
  const finish = async () => {
    if (answers < MIN_ANSWERS && !confirmFinish) { setConfirmFinish(true); return; }
    recording.current?.cancel(); stopListening(); window.speechSynthesis?.cancel(); player.current?.pause();
    setFinishing(true); setError("");
    const r = await finishInterview(props.sessionId);
    if (!r.ok) { setError(r.message ?? "Scoring failed. Please try again."); setFinishing(false); return; }
    router.refresh();
  };

  const flag = async (t: TurnView) => {
    const r = await flagTurn(t.id);
    if (r.ok) setTurns((x) => x.map((y) => (y.id === t.id ? { ...y, disputed: true } : y)));
    else setError(r.message ?? "That couldn't be saved.");
  };

  const left = endsAt ? Math.max(0, endsAt - now) : props.remainingMs;
  const name = props.partnerName;
  const canTalk = started && !busy && !speaking && !transcribing && !over && !finishing;
  const status = !started ? "" : finishing ? "Scoring your interview… this takes up to a minute." : busy ? `${name} is thinking…`
    : speaking ? `${name} is speaking…` : listening ? "Listening… a pause of about two seconds sends your answer."
    : transcribing ? "Turning your answer into text…"
    : over ? `${name} has finished. Press "Finish and see my report".` : mode === "voice" ? "Your turn. Press \"Speak\" when you're ready." : "Your turn. Type your answer.";

  return (
    <div className="stack" style={{ gap: 16 }}>
      <section className="card stack" style={{ gap: 8 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, flexWrap: "wrap" }}>
          <h1 style={{ margin: 0 }}>{props.topicTitle}</h1>
          <span className="stat" aria-label={`${clock(left)} left`}>{clock(left)}</span>
        </div>
        <p className="small muted" style={{ margin: 0 }}>{props.brief}</p>
        {started && !over && left > 0 && left <= 120_000 && (
          <p className="notice info small" role="status" style={{ margin: 0 }}>About 2 minutes left. {name} will ask one last question soon.</p>
        )}
        <label className="small"><input type="checkbox" checked={readAloud} onChange={(e) => setReadAloud(e.target.checked)} /> Read {name}&apos;s questions aloud</label>
        <p className="small muted" style={{ margin: 0 }}>
          {name} is an AI. What you see is saved exactly as heard and can&apos;t be edited; if a line is wrong, mark it
          &ldquo;not what I said&rdquo; and it won&apos;t count against you. {props.voice.notice}
        </p>
      </section>

      <section className="card stack" style={{ gap: 10 }}>
        <div role="log" aria-live="polite" aria-label="Interview transcript" className="stack" style={{ gap: 10, maxHeight: "55vh", overflowY: "auto" }}>
          {turns.map((t) => (
            <div key={t.id} className={`bubble ${t.speaker === "learner" ? "me" : "tutor"}`} style={t.disputed ? { opacity: 0.6 } : undefined}>
              <p style={{ margin: 0 }}>{t.text}</p>
              <p className="small muted" style={{ margin: "4px 0 0" }}>
                {t.speaker === "partner" ? name : "You"}{t.input_mode === "voice" ? " · spoken" : ""}
                {t.speaker === "partner" && <> · <button type="button" className="linkish" onClick={() => void say(t, true)}>Hear again</button></>}
                {t.speaker === "learner" && !t.disputed && !t.id.startsWith("local-") && <> · <button type="button" className="linkish" onClick={() => void flag(t)}>That is not what I said</button></>}
                {t.disputed && " · Marked as not what you said; left out of your feedback."}
              </p>
            </div>
          ))}
          {listening && live && <div className="bubble me" aria-label="What you are saying now" style={{ opacity: 0.7 }}><p style={{ margin: 0 }}>{live}</p></div>}
          <div ref={end} />
        </div>

        {!started ? (
          <div className="stack" style={{ gap: 8 }}>
            <p style={{ margin: 0 }}>{answers ? "Welcome back. Ready to continue?" : `${name} will start. Make sure your sound is on.`}</p>
            <div><button className="btn primary" onClick={() => void begin()}>{answers ? "Continue the interview" : "Start the interview"}</button></div>
          </div>
        ) : (
          <p className="small" role="status" style={{ margin: 0 }}><strong>{status}</strong></p>
        )}

        {started && mode === "voice" && voiceOk && !listening && canTalk && (
          <div><button type="button" className="btn primary" onClick={listen}>Speak</button>{" "}
            <button type="button" className="btn secondary" onClick={() => setMode("text")}>Type instead</button></div>
        )}
        {started && listening && <div><button type="button" className="btn secondary" onClick={stopListening}>Done speaking</button></div>}

        {started && mode === "text" && (
          <form className="stack" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); const t = typed; setTyped(""); void submit(t, "text"); }}>
            <label className="small" htmlFor="answer">Your answer</label>
            <textarea id="answer" rows={3} maxLength={1200} value={typed} disabled={!canTalk} onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); const t = typed; setTyped(""); void submit(t, "text"); } }}
              placeholder="Type what you would say…" />
            <div><button className="btn primary" disabled={!canTalk || !typed.trim()}>Send</button>{" "}
              {voiceOk && <button type="button" className="btn secondary" onClick={() => setMode("voice")}>Use the microphone</button>}</div>
          </form>
        )}

        {started && audioBlocked && (
          <p className="notice info" role="status" style={{ margin: 0 }}>
            Your phone didn&apos;t play {name}&apos;s voice, so read the question above.{" "}
            <button type="button" className="btn secondary" onClick={() => { const last = [...turns].reverse().find((t) => t.speaker === "partner"); if (last) void speakThenListen(last); }}>Tap to hear {name}</button>
          </p>
        )}
        {notice && <p className="small muted" role="status" style={{ margin: 0 }}>{notice}</p>}
        {error && (
          <p className="notice error" role="alert" style={{ margin: 0 }}>{error}{" "}
            {retry && <button type="button" className="btn secondary" onClick={() => void submit(retry.text, retry.inputMode, retry.timing, retry.id)}>Send again</button>}
          </p>
        )}

        {started && (
          <div className="stack" style={{ gap: 8, borderTop: "1px solid var(--line)", paddingTop: 12 }}>
            {confirmFinish && (
              <p className="notice info" role="alert" style={{ margin: 0 }}>
                You have given {answers} answer{answers === 1 ? "" : "s"}. With fewer than {MIN_ANSWERS} the report has measurements but no score,
                and this still uses one attempt.
              </p>
            )}
            <div>
              <button className={`btn ${over ? "primary" : "secondary"}`} disabled={finishing || answers === 0} onClick={() => void finish()}>
                {finishing ? "Scoring…" : confirmFinish ? "Finish anyway" : "Finish and see my report"}
              </button>
              {confirmFinish && <> <button className="btn secondary" onClick={() => setConfirmFinish(false)}>Keep talking</button></>}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
