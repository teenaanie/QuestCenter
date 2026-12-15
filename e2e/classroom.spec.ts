import { test, expect } from "@playwright/test";
import { signIn, openFolds } from "./helpers";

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
  const batchLink = page.locator("main:visible").getByRole("link", { name: /Sample Data Analytics/ }).first();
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
  // The real Panaah batch holds the Classroom link (0037); only a founder or its own teacher can see it.
  await signIn(page, "founder");
  await page.goto("/admin/batches");
  await page.locator("main:visible").getByRole("link", { name: "Panaah Data Analytics 2026-27", exact: true }).first().click();
  await page.waitForURL(/\/batch\/[0-9a-f-]{36}$/);
  await page.goto(`${page.url()}/classroom`);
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

test("Teachers in Classroom list shows how each teacher matches (nothing is added)", async ({ page }) => {
  await signIn(page, "founder");
  await page.goto("/admin/batches");
  await page.locator("main:visible").getByRole("link", { name: "Panaah Data Analytics 2026-27", exact: true }).first().click();
  await page.waitForURL(/\/batch\/[0-9a-f-]{36}$/);
  await page.goto(`${page.url()}/classroom`);
  const main = page.locator("main:visible").first();
  const h = main.getByRole("heading", { name: /Teachers in Classroom/ });
  test.skip(!(await h.count()), "No Classroom teachers synced yet");
  await openFolds(page);
  const rows = main.locator("section.fold").filter({ has: h }).locator("tbody tr");
  await expect(rows.first()).toBeVisible();
  await expect(rows.first().locator("td").nth(2)).toHaveText(/Teaches this batch|Teacher|TQC teacher|another partner|another role|Switched off|Not in QuestConnect/);
});
