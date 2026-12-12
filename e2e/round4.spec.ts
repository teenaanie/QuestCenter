import { test, expect } from "@playwright/test";
import { signIn } from "./helpers";

test.describe("Partner admin: Our students", () => {
  test.beforeEach(async ({ page }) => signIn(page, "partner.panaah"));

  test("has Students and Job interviews tabs, a search, and Add student with a batch choice", async ({ page }) => {
    await page.goto("/partner/students");
    const main = page.locator("main:visible").first();
    await expect(main.getByRole("link", { name: /^Students \(\d+\)/ })).toHaveAttribute("aria-current", "page");
    await expect(main.getByRole("link", { name: /^Job interviews \(\d+\)/ })).toBeVisible();
    await main.getByRole("button", { name: "+ Add student" }).click();
    await expect(page.getByRole("dialog", { name: "Add a student" }).getByLabel("Batch")).toBeVisible();
    await page.keyboard.press("Escape");
    await main.getByLabel("Student name or email").fill("zzzz-nobody");
    await expect(main.getByText('No students match "zzzz-nobody".')).toBeVisible();
  });

  test("My profile lets an admin set the organisation's website and Maps link", async ({ page }) => {
    await page.goto("/profile");
    const main = page.locator("main:visible").first();
    await expect(main.getByRole("heading", { name: /Your organisation/ })).toBeVisible();
    for (const l of [/^Website/, /^Google Maps link/]) await expect(main.getByLabel(l).first()).toBeVisible();
    await expect(main.getByRole("button", { name: "Save organisation details" })).toBeVisible();
  });
});

test("partner viewer sees the organisation details read-only on My profile", async ({ page }) => {
  await signIn(page, "partner.viewer");
  await page.goto("/profile");
  const main = page.locator("main:visible").first();
  await expect(main.getByRole("heading", { name: /Your organisation/ })).toBeVisible();
  await expect(main.getByRole("button", { name: "Save organisation details" })).toHaveCount(0);
});

test("teacher's Manage dialog has tabs for an extra attempt and a technical result", async ({ page }) => {
  await signIn(page, "teacher.panaah");
  await page.getByRole("link", { name: "Open batch" }).first().click();
  await page.waitForURL(/\/batch\/[0-9a-f-]{36}$/);
  await page.getByRole("navigation", { name: "Batch actions" }).getByRole("link", { name: "Interviews" }).click();
  await page.getByRole("button", { name: "Manage" }).first().click();
  const dlg = page.getByRole("dialog").filter({ has: page.getByRole("tab") }).first();
  await expect(dlg.getByRole("tab", { name: "Extra English attempt" })).toHaveAttribute("aria-selected", "true");
  await dlg.getByRole("tab", { name: "Technical result" }).click();
  await expect(dlg.getByLabel(/Date of the interview/)).toBeVisible();
  const reason = dlg.getByLabel(/Reason/);
  await expect(reason).toBeHidden();
  // Labels sit at the left, not pushed to the right edge.
  const box = await dlg.getByLabel(/Score/).boundingBox();
  const dbox = await dlg.boundingBox();
  expect(box!.x - dbox!.x).toBeLessThan(60);
});

test("teacher can search a batch's students", async ({ page }) => {
  await signIn(page, "teacher.panaah");
  await page.getByRole("link", { name: "Open batch" }).first().click();
  await page.waitForURL(/\/batch\/[0-9a-f-]{36}$/);
  await page.getByRole("navigation", { name: "Batch actions" }).getByRole("link", { name: "Students", exact: true }).click();
  const main = page.locator("main:visible").first();
  await main.getByLabel("Search students").fill("zzzz-nobody");
  const students = main.locator("table").filter({ has: page.getByRole("columnheader", { name: "Signed in" }) });
  await expect(students.locator("tbody tr")).toHaveCount(0);
});
