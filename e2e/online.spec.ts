import { test, expect } from "@playwright/test";
import { signIn } from "./helpers";

// Online classes (PRD D55): the batch's Meet link, a Join button, WhatsApp
// reminders written for the teacher, and the Google Meet attendance check.
const B = "ab49c335-d443-42ee-b5bf-b6095f502031"; // Sample Data Analytics 2026-27 (demo batch)
const LINK = "https://meet.google.com/tqc-demo-qcx";

test.describe("Online class", () => {
  test("teacher sets the Meet link and gets ready-written WhatsApp reminders", async ({ page }) => {
    await signIn(page, "teacher.panaah");
    await page.goto(`/batch/${B}`);
    await page.getByRole("button", { name: /online class link/i }).click();
    const dlg = page.getByRole("dialog");
    await dlg.getByLabel(/Google Meet/).fill(LINK);
    await dlg.getByRole("button", { name: "Save link" }).click();
    await expect(dlg).toBeHidden();
    await page.goto(`/batch/${B}`);
    await expect(page.getByRole("link", { name: /Join online class/ })).toHaveAttribute("href", LINK);

    const group = page.getByRole("link", { name: "WhatsApp reminder for the class group" });
    const href = decodeURIComponent((await group.getAttribute("href")) ?? "");
    expect(href).toMatch(/^https:\/\/wa\.me\/\?text=Hi everyone,/);
    expect(href).toContain(`Join the online class: ${LINK}`);
    expect(href).toContain("Google Classroom: https://classroom.google.com/");

    await page.goto(`/batch/${B}/people`);
    const one = page.getByRole("link", { name: /^WhatsApp a class reminder to / }).first();
    expect(decodeURIComponent((await one.getAttribute("href")) ?? "")).toMatch(/^https:\/\/wa\.me\/\d*\?text=Hi \S+,\nReminder/);
  });

  test("student sees the Join button", async ({ page }) => {
    await signIn(page, "student");
    await page.goto("/student/batch");
    await expect(page.getByRole("link", { name: /Join online class/ })).toHaveAttribute("href", LINK);
    await expect(page.getByRole("link", { name: /WhatsApp/ })).toHaveCount(0);
  });

  test("Meet attendance check explains itself when there's nothing to read", async ({ page }) => {
    await signIn(page, "teacher.panaah");
    await page.goto(`/batch/${B}/attendance`);
    await page.getByRole("link", { name: "Check Google Meet" }).click();
    await expect(page.getByRole("heading", { name: "Google Meet attendance" })).toBeVisible();
    // The demo link has no real call, so one of the plain explanations shows.
    await expect(page.getByRole("status").or(page.getByRole("table"))).toBeVisible();
  });

  test("students can't open the Meet check", async ({ page }) => {
    await signIn(page, "student");
    const r = await page.goto(`/batch/${B}/attendance/meet`);
    expect([200, 404]).toContain(r?.status());
    await expect(page.getByRole("heading", { name: "Google Meet attendance" })).toHaveCount(0);
  });
});
