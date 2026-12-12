import { test, expect } from "@playwright/test";
import { signIn } from "./helpers";

// On a phone the side menu becomes a drawer.
test("phone: menu drawer opens and closes", async ({ page }) => {
  await signIn(page, "student");
  const button = page.locator("button.menu-button"); // reads "Menu", then "Close" while open
  await expect(button).toBeVisible();
  await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(button).toHaveAttribute("aria-expanded", "false");
});

// The attendance month view scrolls sideways on a phone, with names kept in view.
test("phone: attendance month view scrolls with the names column fixed", async ({ page }) => {
  await signIn(page, "teacher.panaah");
  const href = await page.getByRole("link", { name: "Open batch" }).first().getAttribute("href");
  const id = href!.match(/batch\/([0-9a-f-]{36})/)![1];
  await page.goto(`/batch/${id}/attendance?view=month&month=2026-12`);
  const wrap = page.locator(".month-wrap").first();
  await expect(wrap).toBeVisible();
  // The page itself doesn't scroll sideways; only the grid does.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  const name = page.locator("table.month-grid tbody th.sticky-col").first();
  const before = await name.boundingBox();
  await wrap.evaluate((el) => { el.scrollLeft = 200; });
  const after = await name.boundingBox();
  expect(Math.round(after!.x)).toBe(Math.round(before!.x));
});

test("phone: student's own month calendar fits the screen", async ({ page }) => {
  await signIn(page, "student");
  await page.goto("/student/attendance?month=2026-12");
  await expect(page.locator("table.cal")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});
