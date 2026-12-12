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
    await expect(page.getByRole("link", { name: /Google Classroom/ }).first()).toHaveAttribute("href", /^https:\/\/classroom\.google\.com\//);
    await expect(page.getByText(/Mon.*10:00/).first()).toBeVisible();
    await expect(page.getByText("Assignment 2 due on Saturday").first()).toBeVisible();
    await go(page, "Attendance");
    await expect(page.getByRole("heading", { name: "Every class" })).toBeVisible();
  });

  test("interviews show the English score", async ({ page }) => {
    await go(page, "Interviews");
    await expect(page.getByRole("heading", { name: "English interview", exact: true })).toBeVisible();
    await expect(page.getByText(/58%/).first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "Technical interview" })).toBeVisible();
  });

  test("my details: fill in goals, then put them back", async ({ page }) => {
    await go(page, "My details");
    await expect(page.getByRole("heading", { name: "My details" })).toBeVisible();
    const goals = page.getByLabel("Goals");
    const before = await goals.inputValue();
    const phone = await page.getByLabel("Mobile number").inputValue();
    await goals.fill("A data analyst job (e2e check)");
    await page.getByRole("button", { name: "Save details" }).click();
    await expect(page.getByText("Saved.")).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Goals")).toHaveValue("A data analyst job (e2e check)");
    await expect(page.getByLabel("Mobile number")).toHaveValue(phone);
    await page.getByLabel("Goals").fill(before);
    await page.getByRole("button", { name: "Save details" }).click();
    await expect(page.getByText("Saved.")).toBeVisible();
  });

  test("my details: a wrong mobile number is explained", async ({ page }) => {
    await go(page, "My details");
    await page.getByLabel("Mobile number").fill("12345");
    await page.getByRole("button", { name: "Save details" }).click();
    await expect(page.getByText(/10-digit/)).toBeVisible();
  });

  test("technical interview: start asks first and counts attempts", async ({ page }) => {
    await go(page, "Interviews");
    await expect(page.getByText(/attempts left, and an attempt counts as soon as you start it/)).toBeVisible();
    const start = page.getByRole("button", { name: /Start the technical interview/ });
    await expect(start).toBeVisible();
    // Cancelling the confirmation records nothing and opens no tab.
    let opened = false;
    page.context().once("page", () => { opened = true; });
    page.once("dialog", (d) => { expect(d.message()).toContain("uses one of your technical interview attempts"); void d.dismiss(); });
    await start.click();
    await expect(start).toBeEnabled();
    expect(opened).toBe(false);
  });

  test("Talk to Us: teacher feedback goes only to the founder", async ({ page }) => {
    await go(page, "Talk to Us");
    await page.getByRole("button", { name: "+ Start a conversation" }).click();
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
    await page.getByRole("link", { name: "My certificate" }).first().click();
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

  test("has the reduced alumni menu", async ({ page }) => {
    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav.getByRole("link", { name: "My certificate" })).toBeVisible();
    for (const gone of ["My plan", "Attendance", "Tutor", "Reports"]) {
      await expect(nav.getByRole("link", { name: gone, exact: true })).toHaveCount(0);
    }
  });

  test("Talk to Us shows no ongoing batch feedback forms", async ({ page }) => {
    await page.goto("/student/talk");
    await expect(page.getByRole("heading", { name: "Talk to Us" })).toBeVisible();
    await expect(page.getByText("Week 4 check-in")).toHaveCount(0);
  });

  test("job interviews show the confirmed placement", async ({ page }) => {
    await go(page, "Interviews");
    await expect(page.getByRole("cell", { name: /Sample Retail Co/ })).toBeVisible();
    await expect(page.getByText("Confirmed").first()).toBeVisible();
  });
});
