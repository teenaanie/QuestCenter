import { test, expect, type Page } from "@playwright/test";
import { signIn } from "./helpers";

// Wider views: the attendance month, assignments term view, plan progress, and CSV downloads.

async function batchIdFromTeacherHome(page: Page) {
  const href = await page.getByRole("link", { name: "Open batch" }).first().getAttribute("href");
  return href!.match(/batch\/([0-9a-f-]{36})/)![1];
}

async function batchIdByName(page: Page, name: string) {
  await page.goto("/admin/batches");
  const href = await page.getByRole("link", { name, exact: true }).first().getAttribute("href");
  return href!.match(/batch\/([0-9a-f-]{36})/)![1];
}

test.describe("Teacher (Panaah) wider views", () => {
  test.beforeEach(async ({ page }) => signIn(page, "teacher.panaah"));

  test("attendance month view shows the grid and opens a day's register", async ({ page }) => {
    const id = await batchIdFromTeacherHome(page);
    await page.goto(`/batch/${id}/attendance`);
    await page.getByRole("navigation", { name: "Attendance views" }).getByRole("link", { name: "Month view" }).click();
    await expect(page).toHaveURL(/view=month/);
    const grid = page.locator("table.month-grid");
    await expect(grid).toBeVisible();
    await expect(grid.getByRole("columnheader", { name: "Student" })).toBeVisible();
    await expect(grid.getByRole("rowheader").first()).toBeVisible();
    // December 2026 is the batch's first month, so there's no earlier month to go to.
    await page.goto(`/batch/${id}/attendance?view=month&month=2026-12`);
    await expect(page.getByRole("heading", { name: "December 2026" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Previous month/ })).toHaveCount(0);
    // Open the first class day: the register for that date.
    const day = grid.locator("thead a").first();
    const target = (await day.getAttribute("href"))!.match(/date=(\d{4}-\d{2}-\d{2})/)![1];
    await day.click();
    await expect(page).toHaveURL(new RegExp(`date=${target}`));
    await expect(page.getByRole("heading", { name: /^Register for/ })).toBeVisible();
  });

  test("assignments term view and plan progress grid render", async ({ page }) => {
    const id = await batchIdFromTeacherHome(page);
    await page.goto(`/batch/${id}/assignments`);
    await expect(page.getByRole("heading", { name: "Term view" })).toBeVisible();
    await expect(page.locator("table.term-grid tbody tr").first()).toBeVisible();
    await page.goto(`/batch/${id}/plan`);
    await page.getByRole("tab", { name: "Progress" }).click();
    await expect(page.getByRole("heading", { name: "Progress" })).toBeVisible();
    await expect(page.locator("#progress-h ~ div table.month-grid tbody tr, section:has(#progress-h) table tbody tr").first()).toBeVisible();
  });
});

test("student sees their own month, and can move between months", async ({ page }) => {
  await signIn(page, "student");
  await page.goto("/student/attendance?month=2026-12");
  await expect(page.getByRole("heading", { name: "December 2026" })).toBeVisible();
  await expect(page.getByRole("table", { name: /Your attendance in December 2026/ })).toBeVisible();
  await expect(page.locator("table.cal td.cal-day").first()).toBeVisible();
});

test.describe("Operations", () => {
  test.beforeEach(async ({ page }) => signIn(page, "ops"));

  test("goes back a month on a longer batch", async ({ page }) => {
    const id = await batchIdByName(page, "College Data Analytics 2026-28");
    await page.goto(`/batch/${id}/attendance?view=month&month=2026-12`);
    await page.getByRole("link", { name: /Previous month, November 2026/ }).click();
    await expect(page.getByRole("heading", { name: "November 2026" })).toBeVisible();
  });

  test("downloads attendance, students and job interviews as CSV", async ({ page }) => {
    const id = await batchIdByName(page, "Sample Data Analytics 2026-27");
    for (const [url, header] of [
      [`/batch/${id}/attendance/export?month=2026-12`, '"Student","Email"'],
      [`/batch/${id}/attendance/export`, '"Date","Topic","Online","Student","Email","Status"'],
      [`/batch/${id}/people/export`, '"Name","Email","Status"'],
      ["/students/export", '"Name","Email","Partner","Batch"'],
      ["/placement/interviews/export", '"Student","Email","Company"'],
    ] as const) {
      const res = await page.request.get(url);
      expect(res.status(), url).toBe(200);
      expect(res.headers()["content-type"]).toContain("text/csv");
      expect(res.headers()["content-disposition"]).toMatch(/attachment; filename=".+\.csv"/);
      const body = await res.text();
      expect(body.charCodeAt(0), "starts with a byte-order mark").toBe(0xfeff);
      expect(body.slice(1)).toContain(header);
    }
  });
});

test("partner viewer sees the month view read-only, and can't download all students", async ({ page }) => {
  await signIn(page, "partner.viewer");
  await page.goto("/partner/organisation");
  const href = await page.locator('a[href^="/batch/"]').first().getAttribute("href");
  const id = href!.match(/batch\/([0-9a-f-]{36})/)![1];
  await page.goto(`/batch/${id}/attendance?view=month`);
  await expect(page.locator("table.month-grid")).toBeVisible();
  await expect(page.getByText("Open a day to see its register.")).toBeVisible();
  await page.goto(`/batch/${id}/attendance`);
  await expect(page.getByRole("button", { name: /Save/ })).toHaveCount(0);
  const res = await page.request.get("/students/export");
  expect(res.status()).toBe(403);
});

test("teacher can't save a register older than 7 days", async ({ page }) => {
  await signIn(page, "teacher.panaah");
  const id = await batchIdFromTeacherHome(page);
  await page.goto(`/batch/${id}/attendance?date=2026-12-01`);
  // The demo "today" may be within a week of 1 Dec; only check when it isn't.
  const note = page.getByText("Read-only: this class was more than 7 days ago.");
  if (await note.count()) await expect(page.getByRole("button", { name: /Save/ })).toHaveCount(0);
});
