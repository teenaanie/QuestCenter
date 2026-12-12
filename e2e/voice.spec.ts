import { test, expect } from "@playwright/test";
import { signIn } from "./helpers";

/**
 * The English interview with Sarvam voice, end to end: Maya's question is read
 * aloud by Sarvam, the student answers into the microphone, a pause sends the
 * answer, Sarvam's text is saved, and Maya replies.
 *
 * Opt-in (it costs one Claude reply). Run the app with Sarvam pointed at the
 * stand-in, then:
 *   node scripts/sarvam-standin.mjs &
 *   SARVAM_API_KEY=standin SARVAM_API_URL=http://127.0.0.1:3999 npx next start -p 3100 &
 *   VOICE_E2E=1 BASE_URL=http://localhost:3100 npx playwright test --project=voice
 * Against real Sarvam, give a WAV of real speech followed by a few seconds of
 * quiet, and a pattern for what it says:
 *   VOICE_E2E=1 VOICE_MIC_WAV=answer.wav VOICE_EXPECT="data analytics" BASE_URL=... npx playwright test --project=voice
 * The session is left under 3 minutes old, so it doesn't use one of the
 * student's attempts once it is closed (see interview_allowance).
 */
test.skip(!process.env.VOICE_E2E, "Set VOICE_E2E=1 to run the voice test (it costs one Claude reply).");

test("student answers by voice; Sarvam turns it into text and Maya replies", async ({ page }) => {
  test.setTimeout(120_000);
  const speech: string[] = [];
  page.on("response", (r) => { if (/\/api\/interview\/.+\/(speech|transcribe)$/.test(r.url())) speech.push(`${r.url().split("/").pop()} ${r.status()}`); });

  // Timing: when each answer is sent, and when Maya's voice starts playing.
  await page.addInitScript(() => {
    const w = window as unknown as { __plays: number[] };
    w.__plays = [];
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      if (this.src.length > 200) w.__plays.push(Date.now());   // not the silent unlock clip
      return play.call(this);
    };
  });
  let sentAt = 0;
  page.on("request", (r) => { if (r.method() === "POST" && r.headers()["next-action"] && !sentAt && speech.includes("transcribe 200")) sentAt = Date.now(); });
  const startedAt = { tap: 0 };

  await signIn(page, "student");
  await page.goto("/student/interview");
  const active = page.getByRole("link", { name: "Continue your interview" });
  if (await active.count()) await active.click();
  else { await page.getByRole("button", { name: "Start a practice interview" }).click(); await page.getByRole("button", { name: "Start interview" }).click(); }
  await page.waitForURL(/\/interview\/[0-9a-f-]{36}$/);
  await expect(page.getByText("sent to Sarvam AI")).toBeVisible();

  // A student reads the question before pressing Start; Maya's voice is prepared meanwhile.
  await page.waitForTimeout(4000);
  startedAt.tap = Date.now();
  await page.getByRole("button", { name: /Start the interview|Continue the interview/ }).click();
  // Maya's question is read aloud by (stand-in) Sarvam, then the microphone opens by itself.
  await expect.poll(() => speech.some((s) => s === "speech 200"), { timeout: 20_000 }).toBe(true);
  // The fake microphone "speaks" for 1.5 s, then pauses; the pause sends the answer.
  const said = new RegExp(process.env.VOICE_EXPECT ?? "I studied commerce and I enjoy working with data\\.", "i");
  await expect(page.locator(".bubble.me").filter({ hasText: said })).toBeVisible({ timeout: 45_000 });
  console.log("Saved answer:", await page.locator(".bubble.me").filter({ hasText: said }).first().locator("p").first().innerText());
  expect(speech).toContain("transcribe 200");
  await expect(page.locator(".bubble.me").filter({ hasText: "spoken" }).first()).toBeVisible();
  // Maya answers (a real Claude reply).
  await expect(page.locator(".bubble.tutor")).toHaveCount(2, { timeout: 45_000 });
  await expect.poll(() => page.evaluate(() => (window as unknown as { __plays: number[] }).__plays.length), { timeout: 20_000 }).toBeGreaterThanOrEqual(2);
  const plays = await page.evaluate(() => (window as unknown as { __plays: number[] }).__plays);
  console.log(`TIMING first question: ${plays[0] - startedAt.tap} ms from Start to Maya's voice`);
  console.log(`TIMING reply: ${plays[1] - sentAt} ms from sending the answer to Maya's voice`);
  await page.close();
});
