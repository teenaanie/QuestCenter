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

test("learning plan page is split into tabs, each with a short explanation, and a tab can be reopened from the address", async ({ page }) => {
  await signIn(page, "teacher.panaah");
  await page.getByRole("link", { name: "Open batch" }).first().click();
  await page.waitForURL(/\/batch\/[0-9a-f-]{36}$/);
  await page.getByRole("navigation", { name: "Batch actions" }).getByRole("link", { name: "Learning plan and breaks" }).click();
  const tabs = page.getByRole("tablist").first();
  for (const name of ["Plan", "Progress", "Holidays and breaks", "Adjust for a student"]) await expect(tabs.getByRole("tab", { name })).toBeVisible();
  // Each tab shows its own one-line explanation, and only the open tab is on screen.
  await expect(page.locator(".tab-panel:visible .tab-intro")).toContainText(/plan for the whole batch/);
  await tabs.getByRole("tab", { name: "Holidays and breaks" }).click();
  await expect(page.locator(".tab-panel:visible .tab-intro")).toContainText(/pauses the plan/);
  await expect(page.getByRole("button", { name: "+ Add break" })).toBeVisible();
  await expect(page).toHaveURL(/tab=breaks/);
  await page.reload();
  await expect(tabs.getByRole("tab", { name: "Holidays and breaks" })).toHaveAttribute("aria-selected", "true");
  // The student list has a search box.
  await tabs.getByRole("tab", { name: "Adjust for a student" }).click();
  await expect(page.getByLabel("Find a student")).toBeVisible();
});

test("interviews list is paged, 20 students at a time, and search still works", async ({ page }) => {
  await signIn(page, "teacher.panaah");
  await page.getByRole("link", { name: "Open batch" }).first().click();
  await page.waitForURL(/\/batch\/[0-9a-f-]{36}$/);
  await page.getByRole("navigation", { name: "Batch actions" }).getByRole("link", { name: "Interviews" }).click();
  await page.waitForURL(/\/interviews$/);
  await expect(page.locator("table.table tbody tr")).toHaveCount(20);
  await expect(page.getByRole("navigation", { name: "Pages" })).toContainText("Showing 1–20");
  await page.getByRole("link", { name: "Next →" }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(page.locator("table.table tbody tr")).toHaveCount(4);
  await expect(page.getByRole("link", { name: "← Previous" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Next →" })).toHaveCount(0);
});

test("long student lists on the assignments and plan pages are paged, 20 at a time", async ({ page }) => {
  await signIn(page, "teacher.panaah");
  await page.getByRole("link", { name: "Open batch" }).first().click();
  await page.waitForURL(/\/batch\/[0-9a-f-]{36}$/);
  const base = page.url();
  // Assignments term view: 24 students, 20 on the first page; the totals row still counts everyone.
  await page.goto(`${base}/assignments`);
  const term = page.locator("table.term-grid");
  await expect(term.locator("tbody tr")).toHaveCount(20);
  await expect(page.getByRole("navigation", { name: "Pages" }).first()).toContainText("Showing 1–20 of 24");
  await expect(term.locator("tfoot")).toContainText("/24");
  await page.getByRole("button", { name: "Next →" }).first().click();
  await expect(term.locator("tbody tr")).toHaveCount(4);
  // Plan progress grid.
  await page.goto(`${base}/plan?tab=progress`);
  const grid = page.locator("table.month-grid");
  await expect(grid.locator("tbody tr")).toHaveCount(20);
  // Adjust-a-student list keeps its tab and pages through the address.
  await page.goto(`${base}/plan?tab=adjust`);
  await expect(page.locator('.tab-panel:visible a[href*="/plan/student/"]')).toHaveCount(20);
  await page.getByRole("link", { name: "Next →" }).click();
  await expect(page).toHaveURL(/tab=adjust/);
  await expect(page).toHaveURL(/page=2/);
  await expect(page.locator('.tab-panel:visible a[href*="/plan/student/"]')).toHaveCount(4);
  await expect(page.getByRole("tab", { name: "Adjust for a student" })).toHaveAttribute("aria-selected", "true");
});

test("a student's details page lists their assignments and offers WhatsApp messages to the teacher", async ({ page }) => {
  await signIn(page, "teacher.panaah");
  await page.getByRole("link", { name: "Open batch" }).first().click();
  await page.waitForURL(/\/batch\/[0-9a-f-]{36}$/);
  await page.goto(`${page.url()}/people?q=Demo%20Student`);
  await page.getByRole("link", { name: "Demo Student", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Demo Student", level: 1 })).toBeVisible();
  const assignments = page.locator("section", { has: page.getByRole("heading", { name: /^Assignments · / }) });
  await expect(assignments.getByText(/\d+ of \d+ handed in/)).toBeVisible();
  await expect(assignments.getByRole("columnheader", { name: "Score" })).toBeVisible();
  const wa = page.getByRole("link", { name: /About their assignments/ });
  await expect(wa).toHaveAttribute("href", /^https:\/\/wa\.me\/\d*\?text=/);
  await expect(page.getByRole("link", { name: /Class reminder/ })).toHaveAttribute("href", /^https:\/\/wa\.me\//);
  // The message names the student and is written to be checked before sending (nothing is sent by the app).
  expect(decodeURIComponent((await wa.getAttribute("href"))!)).toContain("Hi Demo,");
});

test("WhatsApp messages on a student's page: partner admin, partner viewer and founder all get them", async ({ page }) => {
  const open = async (who: Parameters<typeof signIn>[1], listUrl: string) => {
    await page.context().clearCookies();
    await signIn(page, who);
    await page.goto(listUrl);
    await page.getByRole("link", { name: "Demo Student", exact: true }).first().click();
    await expect(page.getByRole("heading", { name: "Demo Student", level: 1 })).toBeVisible();
    await expect(page.getByRole("heading", { name: /^Assignments/ }).first()).toBeVisible();
  };
  await open("partner.panaah", "/partner/students?q=Demo%20Student");
  await expect(page.getByRole("link", { name: /About their assignments/ })).toBeVisible();
  await open("founder", "/students?q=Demo%20Student");
  await expect(page.getByRole("link", { name: /About their assignments/ })).toBeVisible();
  await open("partner.viewer", "/partner/students?q=Demo%20Student");
  await expect(page.getByRole("link", { name: /About their assignments/ })).toBeVisible();
  // A viewer still can't change the student's details.
  await expect(page.getByRole("button", { name: "Save details" })).toHaveCount(0);
});
