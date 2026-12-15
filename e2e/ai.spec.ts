import { test, expect } from "@playwright/test";
import { signIn } from "./helpers";

/**
 * The AI features that call Claude, checked for real. Opt-in (AI_E2E=1),
 * because each run costs a few US cents and uses one of the demo student's
 * daily tutor questions.
 *   AI_E2E=1 BASE_URL=https://thequestconnect.vercel.app npx playwright test e2e/ai.spec.ts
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

test("student reads a tutor answer in Hindi and Marathi; the translation is kept", async ({ page }) => {
  test.setTimeout(150_000);
  await signIn(page, "student");
  await page.goto("/student/tutor");
  const answer = page.locator(".bubble.tutor").last();
  await expect(answer).toBeVisible();
  const english = await answer.getByTestId("answer-text").innerText();
  await answer.getByRole("button", { name: "हिंदी" }).click();
  await expect(answer.getByRole("button", { name: "हिंदी" })).toHaveAttribute("aria-pressed", "true", { timeout: 60_000 });
  await expect(answer.getByTestId("answer-text")).toContainText(/[\u0900-\u097F]{3,}/);
  console.log("Hindi:", (await answer.getByTestId("answer-text").innerText()).slice(0, 300));
  await answer.getByRole("button", { name: "मराठी" }).click();
  await expect(answer.getByTestId("answer-text")).toContainText(/[\u0900-\u097F]{3,}/, { timeout: 60_000 });
  console.log("Marathi:", (await answer.getByTestId("answer-text").innerText()).slice(0, 300));
  await answer.getByRole("button", { name: "English" }).click();
  await expect(answer.getByTestId("answer-text")).toHaveAttribute("lang", "en");
  expect(await answer.getByTestId("answer-text").innerText()).toBe(english);
  // Saved: after a reload it appears at once, without calling the AI again.
  await page.reload();
  const again = page.locator(".bubble.tutor").last();
  await again.getByRole("button", { name: "हिंदी" }).click();
  await expect(again.getByTestId("answer-text")).toContainText(/[\u0900-\u097F]{3,}/, { timeout: 2_000 });
});

test("teacher translates a Try-the-tutor answer", async ({ page }) => {
  test.setTimeout(150_000);
  await signIn(page, "teacher.tqc");
  await page.goto("/ops/tutor");
  await page.getByLabel(/Question, as a student would ask it/).fill("What is a mean?");
  await page.getByRole("button", { name: "Ask" }).click();
  const answer = page.locator(".bubble.tutor").last();
  await expect(answer).toBeVisible({ timeout: 60_000 });
  await answer.getByRole("button", { name: "हिंदी" }).click();
  await expect(answer.getByTestId("answer-text")).toContainText(/[\u0900-\u097F]{3,}/, { timeout: 60_000 });
});

test("tutor explains its last answer more simply when asked", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page, "student");
  await page.goto("/student/tutor");
  const before = await page.locator(".bubble.tutor").count();
  test.skip(before === 0, "Needs an earlier answer to follow up on.");
  await page.getByRole("button", { name: "Explain simpler" }).click();
  await expect(page.locator(".bubble.tutor")).toHaveCount(before + 1, { timeout: 60_000 });
  console.log("Simpler:", (await page.locator(".bubble.tutor").last().innerText()).slice(0, 300));
});

test("tutor labels an answer that isn't in TQC material", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page, "student");
  await page.goto("/student/tutor");
  await page.getByLabel("Ask about your course").fill("How do I write a SQL query that joins two tables?");
  await page.locator("form").filter({ has: page.getByLabel("Ask about your course") }).getByRole("button").last().click();
  const answer = page.locator(".bubble.tutor").last();
  await expect(answer).toContainText(/join/i, { timeout: 60_000 });
  await expect(answer).toContainText(/not from TQC material/i);
  console.log("Tutor answer:", (await answer.innerText()).slice(0, 400));
});

test("teacher asks AI to adjust one student's plan, then discards it", async ({ page }) => {
  test.setTimeout(150_000);
  await signIn(page, "teacher.panaah");
  await page.getByRole("link", { name: /Sample Data Analytics/ }).first().click();
  await page.getByRole("link", { name: /Learning plan/ }).first().click();
  const adjust = page.locator("section").filter({ has: page.getByRole("heading", { name: "Adjust for one student" }) });
  await adjust.getByRole("link").first().click();
  await expect(page).toHaveURL(/\/plan\/student\//);
  const discard = page.getByRole("button", { name: "Discard" });
  if (await discard.count()) await discard.first().click();
  await page.getByRole("button", { name: "Suggest an adjustment with AI" }).click();
  await expect(page.getByRole("button", { name: "Discard" })).toBeVisible({ timeout: 120_000 });
  console.log("Adjusted plan:", (await page.locator("main:visible").first().innerText()).slice(0, 500).replace(/\s+/g, " "));
  await page.getByRole("button", { name: "Discard" }).click();
  await expect(page.getByRole("button", { name: "Suggest an adjustment with AI" })).toBeVisible({ timeout: 20_000 });
});

/** Uses one of the demo student's two English attempts: run only with AI_FINISH=1, then give the attempt back. */
test("student finishes a typed English interview and gets a scored report", async ({ page }) => {
  test.skip(!process.env.AI_FINISH, "Set AI_FINISH=1: this uses one English attempt.");
  test.setTimeout(240_000);
  await signIn(page, "student");
  await page.goto("/student/interview");
  const active = page.getByRole("link", { name: "Continue your interview" });
  if (await active.count()) await active.first().click();
  else { await page.getByRole("button", { name: "Start a practice interview" }).click(); await page.getByRole("button", { name: "Start interview" }).click(); }
  await page.getByRole("button", { name: /Start the interview|Continue the interview/ }).click();
  const typeInstead = page.getByRole("button", { name: "Type instead" });
  await page.waitForTimeout(2000);
  if (await typeInstead.count()) await typeInstead.click();
  const answers = [
    "My name is Priya. I finished my BCom this year and now I am learning data analytics at The Quest Center.",
    "I like working with numbers. Last month I made a Tableau chart of our college canteen sales and found the busiest day.",
    "In Pandas I can clean data, group it and find averages. I am still practising joins and charts in Matplotlib.",
    "In five years I want to work as a data analyst in a good company and help my family. I will keep improving my English too.",
  ];
  for (const a of answers) {
    const before = await page.locator(".bubble.tutor").count();
    const box = page.getByLabel("Your answer");
    await expect(box).toBeEnabled({ timeout: 60_000 });
    await box.fill(a);
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect(page.locator(".bubble.tutor")).toHaveCount(before + 1, { timeout: 60_000 });
  }
  await page.getByRole("button", { name: /Finish and see my report|Finish anyway/ }).click();
  await expect(page.getByText(/\b(A1|A2|B1|B2|C1)\b/).first()).toBeVisible({ timeout: 120_000 });
  console.log("Report:", (await page.locator("main:visible").first().innerText()).slice(0, 600).replace(/\s+/g, " "));
});
