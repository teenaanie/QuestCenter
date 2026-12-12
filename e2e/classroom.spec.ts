import { test, expect } from "@playwright/test";
import { signIn } from "./helpers";

test("teacher opens the batch's Google Classroom page", async ({ page }) => {
  await signIn(page, "teacher.panaah");
  await page.getByRole("link", { name: "Open batch" }).first().click();
  await page.waitForURL(/\/batch\/[0-9a-f-]{36}$/);
  await page.getByRole("navigation", { name: "Batch actions" }).getByRole("link", { name: "Google Classroom sync" }).click();
  const main = page.locator("main:visible").first();
  await expect(main.getByRole("heading", { name: "Google Classroom", level: 1 })).toBeVisible();
  // Either not set up yet, or ready to connect / already connected.
  await expect(main.getByRole("heading", { name: /Not set up yet|Connect|Connection/ }).first()).toBeVisible();
});

test("partner viewer has no Classroom sync link", async ({ page }) => {
  await signIn(page, "partner.viewer");
  await page.goto("/partner/students");
  const batchLink = page.locator("main:visible").getByRole("link", { name: /Panaah Data Analytics/ }).first();
  if (await batchLink.count()) {
    await batchLink.click();
    await expect(page.getByRole("link", { name: "Google Classroom sync" })).toHaveCount(0);
  }
});

test("daily sync refuses calls without the secret", async ({ request }) => {
  const r = await request.get("/api/classroom/cron");
  expect(r.status()).toBe(401);
});

test("a forged Google return is refused", async ({ page }) => {
  await signIn(page, "teacher.panaah");
  await page.goto("/api/classroom/callback?code=x&state=forged.state");
  await expect(page).not.toHaveURL(/\/classroom\?connected/);
});

test("Needs linking list has tick boxes and Select all (nothing is added)", async ({ page }) => {
  await signIn(page, "teacher.panaah");
  await page.goto("/batch/ab49c335-d443-42ee-b5bf-b6095f502031/classroom");
  const main = page.locator("main:visible").first();
  await main.getByRole("heading", { name: "Google Classroom", level: 1 }).waitFor();
  const heading = main.getByRole("heading", { name: /Needs linking/ });
  test.skip(!(await heading.count()), "No Needs linking list right now");
  const boxes = main.locator('input[name="email"]:not(:disabled)');
  const n = await boxes.count();
  await main.getByLabel(/Select all/).check();
  await expect(main.locator('input[name="email"]:checked')).toHaveCount(n);
  await main.getByLabel(/Select all/).uncheck();
  await expect(main.locator('input[name="email"]:checked')).toHaveCount(0);
  await expect(main.getByRole("button", { name: "Add ticked students to this batch" })).toBeVisible();
});
