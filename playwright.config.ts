import { defineConfig, devices } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";

/**
 * The voice test (VOICE_E2E=1) talks into a fake microphone: a WAV that holds
 * 1.5 s of tone, standing in for an answer, then 4 s of quiet so the screen
 * hears the pause. It needs the app running with Sarvam pointed at
 * scripts/sarvam-standin.mjs, and costs one Claude reply.
 */
const FAKE_MIC = process.env.VOICE_MIC_WAV ?? "test-results/fake-mic.wav";
if (process.env.VOICE_E2E && !process.env.VOICE_MIC_WAV) {
  const rate = 16000, tone = rate * 1.5, n = rate * 5.5, b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVE", 8); b.write("fmt ", 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < tone; i++) b.writeInt16LE(Math.round(Math.sin((i / rate) * 2 * Math.PI * 300) * 12000), 44 + i * 2);
  mkdirSync("test-results", { recursive: true });
  writeFileSync(FAKE_MIC, b);
}

/**
 * Journey tests: one file per kind of user, signing in with the test accounts
 * in demo-logins.local.json (git-ignored). Runs against the local app by
 * default; set BASE_URL to test the live site.
 *
 *   npm run e2e                        # local (starts nothing: run `npm run dev` first)
 *   BASE_URL=https://mera-safar-nine.vercel.app npm run e2e
 */
export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 2,
  retries: 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: process.env.BASE_URL ?? "http://localhost:3000",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] }, testIgnore: /(phone|voice)\.spec\.ts/ },
    {
      name: "voice", testMatch: /voice\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"], permissions: ["microphone"],
        launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${FAKE_MIC}`, "--autoplay-policy=no-user-gesture-required"] },
      },
    },
    { name: "phone", use: { ...devices["Pixel 7"] }, testMatch: /phone\.spec\.ts/ },
  ],
});
