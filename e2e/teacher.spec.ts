import { test, expect } from "@playwright/test";
import { signIn, menu, openFolds, keepFolds, stamp } from "./helpers";

// Journey 2: a teacher sees their batch, its programme and content, takes
// attendance, and marks students ready for placement.
for (const who of ["teacher.panaah", "teacher.tqc"] as const) {
  test.describe(`Teacher (${who})`, () => {
    test.beforeEach(async ({ page }) => signIn(page, who));

    test("home lists the Panaah batch", async ({ page }) => {
      await expect(page).toHaveURL(/\/teacher/);
      expect(await menu(page)).toEqual(expect.arrayContaining(["Dashboard", "Reports", "Talk to Us"]));
      await expect(page.getByText("students at risk")).toBeVisible();
      await expect(page.getByRole("heading", { name: "Sample Data Analytics 2026-27" })).toBeVisible();
    });

    test("batch page shows programme, timetable, content and announcements", async ({ page }) => {
      await keepFolds(page);
      await page.getByRole("link", { name: "Open batch" }).first().click();
      await expect(page.getByRole("heading", { name: "Programme" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Batch content" })).toBeVisible();
      // Long pages fold into sections; the first one starts open.
      await expect(page.getByRole("button", { name: /Batch content/ })).toHaveAttribute("aria-expanded", "false");
      await openFolds(page);
      await expect(page.getByText(/Links students need beyond the programme and Google Classroom/)).toBeVisible();
      await expect(page.getByRole("heading", { name: "Announcements" })).toBeVisible();
    });

    test("attendance register saves (re-saves today's marks unchanged)", async ({ page }) => {
      test.skip(who !== "teacher.panaah", "Only the Panaah batch has a class today in the demo data.");
      await page.getByRole("link", { name: "Take attendance" }).first().click();
      await expect(page).toHaveURL(/\/attendance/);
      await page.getByRole("button", { name: "Save register" }).click();
      await expect(page.getByText(/Register saved for \d+ students/)).toBeVisible({ timeout: 20_000 });
    });

    test("attendance register opens", async ({ page }) => {
      await page.getByRole("link", { name: "Take attendance" }).first().click();
      await expect(page).toHaveURL(/\/attendance/);
      await expect(page.getByText("Demo Student").first()).toBeVisible();
    });

    test("students page has placement marking and the join link", async ({ page }) => {
      await page.getByRole("link", { name: "Open batch" }).first().click();
      await page.waitForURL(/\/batch\/[0-9a-f-]{36}$/);
      await page.goto(`${page.url()}/people`);
      await expect(page.getByRole("columnheader", { name: "Placement" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Join link" })).toBeVisible();
      await expect(page.getByRole("button", { name: /^Mark ready/ }).first()).toBeVisible();
    });

    test("cannot open TQC-only pages", async ({ page }) => {
      await page.goto("/admin/partners");
      await expect(page).toHaveURL(/\/teacher/);
    });
  });
}

// Announcements can be fixed or taken down by whoever can post them.
test("teacher posts, edits and removes an announcement", async ({ page }) => {
  const title = `${stamp()} note`;
  await signIn(page, "teacher.panaah");
  await page.getByRole("link", { name: "Open batch" }).first().click();
  const main = page.locator("main:visible").first();
  await main.getByRole("button", { name: "+ Post announcement" }).click();
  const post = page.getByRole("dialog", { name: "Post an announcement" });
  await post.getByLabel("Title").fill(title);
  await post.getByRole("button", { name: "Post to the batch" }).click();
  await expect(post).toBeHidden();
  await openFolds(page);
  const item = main.getByRole("listitem").filter({ hasText: title });
  await expect(item).toBeVisible();
  await item.getByRole("button", { name: "Edit" }).click();
  const ed = page.getByRole("dialog", { name: "Edit announcement" });
  await ed.getByLabel("Title").fill(`${title} (fixed)`);
  await ed.getByRole("button", { name: "Save announcement" }).click();
  await expect(ed).toBeHidden();
  const fixed = main.getByRole("listitem").filter({ hasText: `${title} (fixed)` });
  await expect(fixed).toContainText("edited");
  await fixed.getByRole("button", { name: "Remove" }).click();
  await page.getByRole("dialog", { name: "Remove this announcement?" }).getByRole("button", { name: "Remove announcement" }).click();
  await expect(main.getByRole("listitem").filter({ hasText: title })).toHaveCount(0);
});
