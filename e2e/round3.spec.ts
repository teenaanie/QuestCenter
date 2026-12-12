import { test, expect } from "@playwright/test";
import { signIn } from "./helpers";

test("student can move to later months of the batch in their attendance", async ({ page }) => {
  await signIn(page, "student");
  await page.goto("/student/attendance");
  const main = page.locator("main:visible").first();
  await expect(main.getByText(/Your batch runs .* Use the arrows/)).toBeVisible();
  await main.getByRole("link", { name: /^Next month/ }).click();
  await expect(page).toHaveURL(/month=\d{4}-\d{2}/);
  await expect(main.locator("td.cal-upcoming").first()).toBeVisible();
});

test("student plan shows tiles and a compact status badge", async ({ page }) => {
  await signIn(page, "student");
  await page.goto("/student/plan");
  const main = page.locator("main:visible").first();
  await expect(main.locator(".stat-tile", { hasText: "units done" })).toBeVisible();
  const chip = main.locator(".chip").first();
  const box = await chip.boundingBox();
  expect(box!.height).toBeLessThan(40);
});

test("teacher can add a plan by AI or from the course modules", async ({ page }) => {
  await signIn(page, "teacher.panaah");
  await page.getByRole("link", { name: "Open batch" }).first().click();
  await page.waitForURL(/\/batch\/[0-9a-f-]{36}$/);
  await page.getByRole("navigation", { name: "Batch actions" }).getByRole("link", { name: "Learning plan and breaks" }).click();
  await page.getByRole("button", { name: /^\+ (Add plan|New version)$/ }).first().click();
  const dlg = page.getByRole("dialog", { name: "Add a plan" });
  await expect(dlg.getByRole("button", { name: "Draft with AI" })).toBeVisible();
  await expect(dlg.getByRole("button", { name: "Start from modules" })).toBeVisible();
});

test("teacher has an Add technical result form with date, score, result and notes", async ({ page }) => {
  await signIn(page, "teacher.panaah");
  await page.getByRole("link", { name: "Open batch" }).first().click();
  await page.waitForURL(/\/batch\/[0-9a-f-]{36}$/);
  await page.getByRole("navigation", { name: "Batch actions" }).getByRole("link", { name: "Interviews" }).click();
  await page.getByRole("button", { name: "+ Add technical result" }).click();
  const dlg = page.getByRole("dialog", { name: "Add a technical result" });
  for (const l of ["Student", /Date of the interview/, /Score/, /Result/, /What happened/]) await expect(dlg.getByLabel(l).first()).toBeVisible();
});
