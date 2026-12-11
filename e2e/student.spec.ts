import { test, expect } from "@playwright/test";
import { signIn, menu, go } from "./helpers";

// Journey 3: a student sees their batch, content, attendance, interviews and
// placement, and can talk to TQC privately.
test.describe("Student", () => {
  test.beforeEach(async ({ page }) => signIn(page, "student"));

  test("home shows the journey", async ({ page }) => {
    await expect(page).toHaveURL(/\/student/);
    await expect(page.getByRole("heading", { name: /Welcome, Demo/ })).toBeVisible();
    expect(await menu(page)).toEqual(expect.arrayContaining(["My journey", "My batch", "My plan", "Attendance", "Tutor", "Interviews", "Talk to Us"]));
    await expect(page.getByRole("heading", { name: "My batch" })).toBeVisible();
  });

  test("my batch and my attendance", async ({ page }) => {
    await go(page, "My batch");
    await expect(page.getByRole("heading", { name: "My batch" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Batch content" })).toBeVisible();
    await go(page, "Attendance");
    await expect(page.getByRole("heading", { name: "Every class" })).toBeVisible();
  });

  test("interviews show the English score", async ({ page }) => {
    await go(page, "Interviews");
    await expect(page.getByRole("heading", { name: "English interview", exact: true })).toBeVisible();
    await expect(page.getByText(/58%/).first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "Technical interview" })).toBeVisible();
  });

  test("Talk to Us: teacher feedback goes only to the founder", async ({ page }) => {
    await go(page, "Talk to Us");
    await page.getByLabel("Feedback about a teacher or class").check();
    await expect(page.getByText("This goes only to the TQC founder. Your teacher will not see it.")).toBeVisible();
  });

  test("cannot open staff pages", async ({ page }) => {
    for (const path of ["/ops", "/placement", "/admin/partners", "/students"]) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/student/);
    }
  });
});

test.describe("Alumni (completed the course)", () => {
  test.beforeEach(async ({ page }) => signIn(page, "alumni"));

  test("gets a certificate that anyone can check", async ({ page, browser }) => {
    await expect(page.getByRole("heading", { name: /You completed the course/ })).toBeVisible();
    await page.getByRole("link", { name: "My certificate" }).click();
    await expect(page.getByText("Certificate of completion")).toBeVisible();
    const code = (await page.locator(".certificate strong").last().innerText()).trim();
    expect(code).toMatch(/^[A-Z0-9]{10}$/);
    // The check page works without signing in.
    const anon = await browser.newContext();
    const p = await anon.newPage();
    await p.goto(`/verify/${code}`);
    await expect(p.getByText("Genuine certificate")).toBeVisible();
    await expect(p.getByRole("heading", { name: "Demo Alumni" })).toBeVisible();
    await anon.close();
  });

  test("job interviews show the confirmed placement", async ({ page }) => {
    await go(page, "Interviews");
    await expect(page.getByText("Sample Retail Co")).toBeVisible();
    await expect(page.getByText("Confirmed").first()).toBeVisible();
  });
});
