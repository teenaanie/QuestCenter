import { test, expect } from "@playwright/test";
import { signIn, stamp } from "./helpers";

// FR-FB-2, FR-NOT-2: a teacher opens a feedback form from a template with a
// choice question; the student is alerted, answers it, and the teacher sees
// counts per option. Forms this test makes are titled "E2E …" and removed after
// the run (feedback_form where title like 'E2E %').
// Opt-in (FEEDBACK_E2E=1): each run opens a real form and alerts the demo batch,
// so clean up afterwards: feedback_form where title like 'E2E %', and their alerts.
test.skip(!process.env.FEEDBACK_E2E, "Set FEEDBACK_E2E=1: this opens a real form and alerts the demo batch.");

test.describe.serial("Feedback form from a template", () => {
  const title = stamp();

  test("teacher opens a form from the Course check-in template", async ({ page }) => {
    await signIn(page, "teacher.panaah");
    await page.getByRole("link", { name: "Open batch" }).first().click();
    await page.waitForURL(/\/batch\/[0-9a-f-]{36}$/);
    await page.goto(`${page.url()}/feedback`);
    await page.getByRole("button", { name: "+ Ask for feedback" }).click();
    await page.getByLabel("Start from a template (optional)").selectOption({ label: "Course check-in" });
    await expect(page.getByLabel("Questions, one per line")).toHaveValue(/^\? How is the pace\? \| Too slow \| Just right \| Too fast$/m);
    await page.getByLabel("Title").fill(title);
    await page.getByRole("button", { name: "Open the form" }).click();
    await expect(page.getByText(/Form opened\. Students in this batch got an alert/)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
  });

  test("student is alerted and answers the choice question", async ({ page }) => {
    await signIn(page, "student");
    await page.goto("/notifications");
    await expect(page.getByText(`New feedback form: ${title}`)).toBeVisible();
    await page.goto("/student/talk");
    const form = page.locator("section", { has: page.getByRole("heading", { name: title }) });
    await form.getByRole("group", { name: "How is the pace?" }).getByLabel("Just right").check();
    await form.getByRole("button", { name: "Send feedback" }).click();
    // Once answered, the form leaves the student's list.
    await expect(page.getByRole("heading", { name: title })).toHaveCount(0, { timeout: 20_000 });
  });

  test("teacher sees the count per option", async ({ page }) => {
    await signIn(page, "teacher.panaah");
    await page.getByRole("link", { name: "Open batch" }).first().click();
    await page.waitForURL(/\/batch\/[0-9a-f-]{36}$/);
    await page.goto(`${page.url()}/feedback`);
    const card = page.locator("section", { has: page.getByRole("heading", { name: title }) });
    await expect(card.getByText("1 answers")).toBeVisible();
    await expect(card.locator("li", { hasText: "Just right" })).toContainText("(100%)");
  });
});

test.describe("Talk to Us keeps what was typed", () => {
  test("a call request asks for a time, and the draft survives a reload", async ({ page }) => {
    await signIn(page, "student");
    await page.goto("/student/talk");
    await expect(page.getByLabel("When is a good time to call you?")).toBeHidden();
    await page.getByLabel("Subject").fill("Draft about placement");
    await page.getByLabel("Tell us more").fill("Typed before a reload.");
    await page.getByLabel("A call or meeting").check();
    await page.getByLabel("When is a good time to call you?").fill("Weekday evenings after 6");
    await page.reload();
    await expect(page.getByLabel("Subject")).toHaveValue("Draft about placement");
    await expect(page.getByLabel("Tell us more")).toHaveValue("Typed before a reload.");
    await expect(page.getByLabel("A call or meeting")).toBeChecked();
    await expect(page.getByLabel("When is a good time to call you?")).toHaveValue("Weekday evenings after 6");
    // Nothing is sent: clear the draft again.
    await page.evaluate(() => sessionStorage.clear());
  });
});

test.describe("Placement salary check", () => {
  test("a very high salary asks first, and cancelling saves nothing", async ({ page }) => {
    await signIn(page, "placement");
    await page.getByRole("link", { name: "Demo Student" }).first().click();
    await page.getByRole("button", { name: "+ Add job interview" }).click();
    await page.getByLabel("Company").fill("E2E Salary Check Ltd");
    await page.getByLabel("Date", { exact: true }).fill("2026-12-01");
    await page.getByLabel(/Monthly salary/).last().fill("200000");
    let asked = "";
    page.once("dialog", (d) => { asked = d.message(); void d.dismiss(); });
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect.poll(() => asked).toContain("unusually high for a fresher");
    await expect(page.getByText("E2E Salary Check Ltd")).toHaveCount(0);
  });
});
