import { test, expect } from "@playwright/test";
import { signIn } from "./helpers";

const PAGES = ["/student", "/student/batch", "/student/plan", "/student/attendance", "/student/tutor", "/student/interview", "/student/profile", "/student/certificate", "/student/talk"];

test("founder views the app as a sample student, read-only, then stops", async ({ page }) => {
  await signIn(page, "founder");
  await page.goto("/admin/batches");
  await page.locator("main:visible").getByRole("link", { name: "Sample Data Analytics 2026-27", exact: true }).first().click();
  await page.waitForURL(/\/batch\/[0-9a-f-]{36}$/);
  await page.goto(`${page.url()}/people`);
  const main = page.locator("main:visible").first();
  await main.locator('a[href*="/students/"][href$="/details"]').first().click();
  await page.waitForURL(/\/students\/[0-9a-f-]{36}\/details/);
  const detailsUrl = page.url();
  const name = (await main.getByRole("heading", { level: 1 }).innerText()).trim();
  await main.getByRole("button", { name: "View as this student" }).click();
  await page.waitForURL(/\/student$/);
  const banner = page.getByRole("status").filter({ hasText: `Viewing as ${name}` });
  await expect(banner).toBeVisible();
  for (const p of PAGES) {
    await page.goto(p);
    await expect(page).toHaveURL(new RegExp(`${p}$`));
    await expect(page.getByRole("status").filter({ hasText: "read-only" })).toBeVisible();
  }
  // Forms are switched off while viewing.
  await page.goto("/student/tutor");
  const box = page.locator("main:visible form textarea, main:visible form input:not([type=hidden])").first();
  if (await box.count()) expect(await box.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe("none");
  // The student's own menu, without the founder's reports.
  await expect(page.getByRole("link", { name: "My batch" }).first()).toBeAttached();
  await page.getByRole("button", { name: /^Stop viewing as/ }).click();
  await page.waitForURL(detailsUrl);
  await page.goto("/student");
  await expect(page).not.toHaveURL(/\/student$/);
});

test("ops has no View as button", async ({ page }) => {
  await signIn(page, "ops");
  await page.goto("/admin/batches");
  await page.locator("main:visible").getByRole("link", { name: "Sample Data Analytics 2026-27", exact: true }).first().click();
  await page.waitForURL(/\/batch\/[0-9a-f-]{36}$/);
  await page.goto(`${page.url()}/people`);
  await page.locator("main:visible").locator('a[href*="/students/"][href$="/details"]').first().click();
  await page.waitForURL(/\/students\/[0-9a-f-]{36}\/details/);
  await expect(page.getByRole("button", { name: "View as this student" })).toHaveCount(0);
});
