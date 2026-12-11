import { test, expect } from "@playwright/test";
import { signIn, menu } from "./helpers";

// Journey 4: placement sees ready students by batch, with their details, and confirms offers.
test.describe("Placement team", () => {
  test.beforeEach(async ({ page }) => signIn(page, "placement"));

  test("students grouped by partner and batch", async ({ page }) => {
    await expect(page).toHaveURL(/\/placement/);
    expect(await menu(page)).toEqual(expect.arrayContaining(["Students", "Reports", "Talk to Us"]));
    await expect(page.getByRole("heading", { name: /Panaah ›/ })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Attendance" }).first()).toBeVisible();
    // Teachers and founders mark readiness; placement only reads it.
    await expect(page.getByRole("button", { name: /^Mark ready/ })).toHaveCount(0);
  });

  test("student detail page has the full picture", async ({ page }) => {
    await page.getByRole("link", { name: "Demo Student" }).first().click();
    await expect(page.getByRole("heading", { name: "Demo Student" })).toBeVisible();
    for (const h of ["Placement readiness", "Attendance", "Interview scores", "Assignments", "Job interviews"]) {
      await expect(page.getByRole("heading", { name: h })).toBeVisible();
    }
  });

  test("ready-only filter", async ({ page }) => {
    await page.getByRole("link", { name: "Ready only" }).click();
    await expect(page).toHaveURL(/show=ready/);
  });

  test("partner, programme and batch filters", async ({ page }) => {
    const main = page.locator("main:visible").first();
    await main.getByLabel("Partner").selectOption("Panaah");
    await main.getByRole("button", { name: "Show" }).click();
    await expect(page).toHaveURL(/partner=Panaah/);
    await expect(main.getByRole("heading", { name: /Panaah ›/ })).toBeVisible();
    await expect(main.getByRole("heading", { name: /Sample Arts and Science College ›/ })).toHaveCount(0);
    // "Ready only" keeps the chosen partner.
    await main.getByRole("link", { name: "Ready only" }).click();
    await expect(page).toHaveURL(/partner=Panaah.*show=ready|show=ready.*partner=Panaah/);
    await expect(main.getByRole("columnheader", { name: /furthest stage/ }).first()).toBeVisible();
  });

  test("students who finished the course stay visible", async ({ page }) => {
    const main = page.locator("main:visible").first();
    // The first match is the batch table; the job-interview list below also names them.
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
    await page.goto("/partner");
    const main = page.locator("main:visible").first();
    await expect(main.getByRole("heading", { name: "Job interviews" })).toBeVisible();
    await main.getByRole("button", { name: "+ Add job interview" }).click();
    await expect(page.getByRole("dialog", { name: "Add a job interview" }).getByRole("option", { name: /Demo Alumni \(completed\)/ })).toBeAttached();
  });

  test("partner viewer can't add one", async ({ page }) => {
    await signIn(page, "partner.viewer");
    await page.goto("/partner");
    const main = page.locator("main:visible").first();
    await expect(main.getByRole("heading", { name: "Job interviews" })).toBeVisible();
    await expect(main.getByRole("button", { name: "+ Add job interview" })).toHaveCount(0);
  });
});
