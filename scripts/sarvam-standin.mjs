// A stand-in for Sarvam's speech API, for testing voice without a Sarvam key or cost.
//   node scripts/sarvam-standin.mjs [port]      (default 3999)
// Then run the app with SARVAM_API_KEY=standin SARVAM_API_URL=http://127.0.0.1:3999
import { createServer } from "node:http";

/** A short 16 kHz mono WAV (a quiet tone), as base64. */
export function toneWav(ms = 400) {
  const rate = 16000, n = Math.round((rate * ms) / 1000), b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVE", 8); b.write("fmt ", 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((i / rate) * 2 * Math.PI * 440) * 3000), 44 + i * 2);
  return b.toString("base64");
}

export function startStandin(port = 3999) {
  const calls = [];
  const server = createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      const keyOk = !!req.headers["api-subscription-key"];
      calls.push({ path: req.url, bytes: body.length, keyOk });
      res.setHeader("content-type", "application/json");
      if (!keyOk) { res.statusCode = 403; return res.end(JSON.stringify({ error: { code: "invalid_api_key" } })); }
      if (req.url === "/speech-to-text") {
        const form = body.toString("latin1");
        if (!form.includes("en-IN") || !form.includes("saaras")) { res.statusCode = 400; return res.end(JSON.stringify({ error: { code: "bad_request" } })); }
        return res.end(JSON.stringify({ transcript: "I studied commerce and I enjoy working with data.", language_code: "en-IN" }));
      }
      if (req.url === "/text-to-speech") {
        const j = JSON.parse(body.toString() || "{}");
        if (!j.text || j.language_code !== "en-IN") { res.statusCode = 400; return res.end(JSON.stringify({ error: { code: "bad_request" } })); }
        // Two pieces, as Sarvam returns for longer text.
        return res.end(JSON.stringify({ audios: [toneWav(300), toneWav(300)] }));
      }
      res.statusCode = 404; res.end("{}");
    });
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({ server, calls })));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.argv[2] ?? 3999);
  await startStandin(port);
  console.log(`Sarvam stand-in listening on http://127.0.0.1:${port}`);
}
