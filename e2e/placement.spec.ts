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
});
