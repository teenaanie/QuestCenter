import { test, expect } from "@playwright/test";
import { signIn } from "./helpers";

/**
 * The AI features that call Claude, checked for real. Opt-in (AI_E2E=1),
 * because each run costs a few US cents and uses one of the demo student's
 * daily tutor questions.
 *   AI_E2E=1 BASE_URL=https://mera-safar-nine.vercel.app npx playwright test e2e/ai.spec.ts
 */
test.skip(!process.env.AI_E2E, "Set AI_E2E=1 to run the tests that call Claude.");

test("tutor answers a course question from TQC material, with its source", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page, "student");
  await page.goto("/student/tutor");
  await page.getByLabel("Ask about your course").fill("What is the difference between mean and median?");
  await page.locator("form").filter({ has: page.getByLabel("Ask about your course") }).getByRole("button").last().click();
  const answer = page.locator(".bubble.tutor").last();
  await expect(answer).toContainText(/median/i, { timeout: 60_000 });
  await expect(answer).toContainText("From TQC material");
  console.log("Tutor answer:", (await answer.innerText()).slice(0, 400));
});

test("tutor labels an answer that isn't in TQC material", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page, "student");
  await page.goto("/student/tutor");
  await page.getByLabel("Ask about your course").fill("How do I write a SQL query that joins two tables?");
  await page.locator("form").filter({ has: page.getByLabel("Ask about your course") }).getByRole("button").last().click();
  const answer = page.locator(".bubble.tutor").last();
  await expect(answer).toContainText(/join/i, { timeout: 60_000 });
  await expect(answer).toContainText("Not from TQC material");
  console.log("Tutor answer:", (await answer.innerText()).slice(0, 400));
});
