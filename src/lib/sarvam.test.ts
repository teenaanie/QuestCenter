import { test, after, before } from "node:test";
import assert from "node:assert/strict";
import { startStandin, toneWav } from "../../scripts/sarvam-standin.mjs";
import { joinWavs, speechToText, textToSpeech, textToSpeechFast, splitForSpeech, wavMs, sarvamConfigured } from "./sarvam.ts";

let stop: () => void;
let calls: { path: string; keyOk: boolean }[];
before(async () => {
  const s = await startStandin(3998);
  stop = () => s.server.close(); calls = s.calls;
  process.env.SARVAM_API_URL = "http://127.0.0.1:3998";
  process.env.SARVAM_API_KEY = "standin";
});
after(() => stop());

test("configured only with a key", () => {
  assert.equal(sarvamConfigured(), true);
});

test("wavMs reads the length of a WAV, 0 for anything else", () => {
  assert.equal(wavMs(Buffer.from(toneWav(400), "base64")), 400);
  assert.equal(wavMs(Buffer.from("not audio")), 0);
});

test("joinWavs joins pieces into one longer WAV, and falls back to the first", () => {
  const joined = joinWavs([toneWav(300), toneWav(300)]);
  assert.equal(wavMs(Buffer.from(joined, "base64")), 600);
  assert.equal(joinWavs(["bm90IGEgd2F2", toneWav(100)]), "bm90IGEgd2F2");
});

test("speech-to-text sends en-IN and saaras, returns text and the audio length", async () => {
  const wav = new Blob([Buffer.from(toneWav(500), "base64")], { type: "audio/wav" });
  const r = await speechToText(wav);
  assert.match(r.transcript, /commerce/);
  assert.equal(r.audioMs, 500);
  assert.ok(calls.some((c) => c.path === "/speech-to-text" && c.keyOk));
});

test("read-aloud joins Sarvam's pieces and counts characters", async () => {
  const r = await textToSpeech("Tell me about yourself.");
  assert.equal(r.characters, 23);
  assert.equal(wavMs(Buffer.from(r.wavBase64, "base64")), 600);
});

test("a Sarvam error is reported by code only", async () => {
  delete process.env.SARVAM_API_KEY;
  await assert.rejects(textToSpeech("Hello"), /HTTP 403 invalid_api_key/);
  process.env.SARVAM_API_KEY = "standin";
});

test("long replies split at sentence ends into at most 3 pieces; short ones stay whole", () => {
  assert.deepEqual(splitForSpeech("Tell me about yourself."), ["Tell me about yourself."]);
  const long = "That sounds like a useful project. What data did you work with, and where did it come from? How did you clean it before making the charts? And what did you find most surprising?";
  const parts = splitForSpeech(long);
  assert.ok(parts.length >= 2 && parts.length <= 3, String(parts.length));
  assert.equal(parts.join(" "), long);
  assert.ok(parts.every((p) => /[.?!]$/.test(p)));
});

test("a split reply is voiced in parallel and joined in order", async () => {
  const before = calls.filter((c) => c.path === "/text-to-speech").length;
  const long = "That sounds like a useful project. What data did you work with, and where did it come from? How did you clean it before making the charts? And what did you find most surprising?";
  const r = await textToSpeechFast(long);
  const n = calls.filter((c) => c.path === "/text-to-speech").length - before;
  assert.ok(n >= 2);
  assert.equal(r.characters, splitForSpeech(long).join("").length);
  assert.equal(wavMs(Buffer.from(r.wavBase64, "base64")), 600 * n);
});
