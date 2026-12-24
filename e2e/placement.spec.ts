import { test, expect } from "@playwright/test";
import { signIn, menu } from "./helpers";

// Journey 4: placement sees ready students by batch, with their details, and confirms offers.
test.describe("Placement team", () => {
  test.beforeEach(async ({ page }) => signIn(page, "placement"));

  test("dashboard is numbers and charts; ready students are a separate list", async ({ page }) => {
    await expect(page).toHaveURL(/\/placement\/dashboard/);
    expect(await menu(page)).toEqual(expect.arrayContaining(["Dashboard", "Ready students", "Reports", "Talk to Us"]));
    let main = page.locator("main:visible").first();
    await expect(main.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();
    for (const t of ["Ready for placement", "Suggested, not yet ready", "Job interviews this month", "Offers to confirm", "Placed (confirmed)", "Average monthly salary"]) {
      await expect(main.locator(".stat-tile", { hasText: t })).toBeVisible();
    }
    await expect(main.getByRole("heading", { name: "Job search progress" })).toBeVisible();
    await expect(main.locator("table:not(.sr-only)")).toHaveCount(0);
    await page.goto("/placement");
    main = page.locator("main:visible").first();
    await expect(main.getByRole("heading", { name: "Ready students", level: 1 })).toBeVisible();
    await expect(main.locator(".stat-tile")).toHaveCount(0);
    await expect(main.getByRole("heading", { name: /Sample NGO ›/ })).toBeVisible();
    await expect(main.getByRole("columnheader", { name: "Attendance" }).first()).toBeVisible();
    // Every student listed carries the ready badge; not-ready students aren't here.
    const rows = main.locator("section.card table:not(.sr-only) tbody tr");
    const n = await rows.count();
    expect(n).toBeGreaterThan(0);
    await expect(main.locator("section.card table:not(.sr-only) tbody tr", { hasText: "Ready for placement" })).toHaveCount(n);
    await expect(main.getByRole("link", { name: "Demo Student" })).toHaveCount(0);
    // Teachers and founders mark readiness; placement only reads it.
    await expect(page.getByRole("button", { name: /^Mark ready/ })).toHaveCount(0);
  });

  test("not-ready students are on a read-only view, suggested first", async ({ page }) => {
    await page.goto("/placement");
    const main = page.locator("main:visible").first();
    await main.getByRole("link", { name: /^Not yet ready/ }).click();
    await expect(page).toHaveURL(/view=not-ready/);
    await expect(main.getByRole("heading", { name: "Students not yet marked ready" })).toBeVisible();
    // The list is paged (20 at a time), so look the student up with the search box.
    await page.goto("/placement?view=not-ready&q=Demo%20Student");
    await expect(main.getByRole("link", { name: "Demo Student" })).toBeVisible();
    await expect(main.getByRole("button", { name: /^Mark ready/ })).toHaveCount(0);
  });

  test("student page shows English practice and mock interviews", async ({ page }) => {
    await page.goto("/placement");
    await page.goto("/placement?view=not-ready&q=Demo%20Student");
    await page.locator("main:visible").first().getByRole("link", { name: "Demo Student" }).first().click();
    const main = page.locator("main:visible").first();
    await expect(main.getByRole("heading", { name: "Demo Student" })).toBeVisible();
    for (const h of ["Placement readiness", "Attendance", "Interview scores", "English practice and mock interviews", "Assignments", "Job interviews"]) {
      await expect(main.getByRole("heading", { name: new RegExp(`^${h}( \\(\\d+\\))?$`) })).toBeVisible();
    }
    const practice = main.locator("section", { has: page.getByRole("heading", { name: "English practice and mock interviews" }) });
    await expect(practice.getByText(/\d+ of \d+ attempts used/).first()).toBeVisible();
    // The demo student's scored attempt, with its report.
    await expect(practice.getByText("Finished").first()).toBeVisible();
    await expect(practice.getByRole("link", { name: "Report" }).first()).toBeVisible();
  });

  test("job interviews and offers page", async ({ page }) => {
    await page.goto("/placement");
    const main = page.locator("main:visible").first();
    await main.getByRole("link", { name: "Job interviews and offers" }).first().click();
    await expect(page).toHaveURL(/\/placement\/interviews/);
    await expect(main.getByRole("heading", { name: "Job interviews and offers", level: 1 })).toBeVisible();
    await expect(main.getByRole("heading", { name: "Pipeline" })).toBeVisible();
    await expect(main.getByRole("button", { name: "+ Add job interview" })).toBeVisible();
    await main.getByRole("link", { name: /^Offers to confirm/ }).click();
    await expect(page).toHaveURL(/show=unconfirmed/);
    await expect(main.getByRole("heading", { name: "Offers to confirm" })).toBeVisible();
  });

  test("partner, programme and batch filters", async ({ page }) => {
    await page.goto("/placement");
    const main = page.locator("main:visible").first();
    await main.getByLabel("Partner").selectOption("Sample NGO");
    await main.getByRole("button", { name: "Apply filters" }).click();
    await expect(page).toHaveURL(/partner=Sample(\+|%20)NGO/);
    await expect(main.getByRole("heading", { name: /Sample NGO ›/ })).toBeVisible();
    await expect(main.getByRole("heading", { name: /Sample Arts and Science College ›/ })).toHaveCount(0);
    // The interviews page keeps the chosen partner.
    await main.getByRole("link", { name: "Job interviews and offers" }).first().click();
    await expect(page).toHaveURL(/\/placement\/interviews\?.*partner=Sample(\+|%20)NGO/);
  });

  test("students who finished the course stay visible", async ({ page }) => {
    await page.goto("/placement");
    await page.goto("/placement?view=not-ready&q=Demo%20Alumni");
    const main = page.locator("main:visible").first();
    const row = main.getByRole("row", { name: /Demo Alumni/ }).first();
    await expect(row).toBeVisible();
    await expect(row.getByText("Completed", { exact: true })).toBeVisible();
    await row.getByRole("link", { name: "Demo Alumni" }).click();
    await expect(page.getByRole("heading", { name: "Demo Alumni" })).toBeVisible();
    await expect(page.locator("main:visible").first().getByRole("heading", { name: "Job interviews" })).toBeVisible();
  });
});

// D19: partner admins record job interviews for their own students (unconfirmed); viewers only read.
test.describe("Partner job interviews", () => {
  test("partner admin can add one, including for alumni", async ({ page }) => {
    await signIn(page, "partner.panaah");
    await page.goto("/partner/students?tab=jobs");
    const main = page.locator("main:visible").first();
    await expect(main.getByRole("heading", { name: "Job interviews" })).toBeVisible();
    await main.getByRole("button", { name: "+ Add job interview" }).click();
    const dialog = page.getByRole("dialog", { name: "Add a job interview" });
    await dialog.getByRole("combobox", { name: "Student" }).fill("alumni");
    await expect(dialog.getByRole("option", { name: /Demo Alumni \(completed\)/ })).toBeVisible();
  });

  test("partner viewer can't add one", async ({ page }) => {
    await signIn(page, "partner.viewer");
    await page.goto("/partner/students?tab=jobs");
    const main = page.locator("main:visible").first();
    await expect(main.getByRole("heading", { name: "Job interviews" })).toBeVisible();
    await expect(main.getByRole("button", { name: "+ Add job interview" })).toHaveCount(0);
  });
});
