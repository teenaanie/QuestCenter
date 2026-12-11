import { test, expect } from "@playwright/test";
import { signIn, menu, go } from "./helpers";

// Operations: everything the founder does, minus founder-only items.
test.describe("Operations", () => {
  test.beforeEach(async ({ page }) => signIn(page, "ops"));

  test("has the TQC menu and dashboard", async ({ page }) => {
    await expect(page).toHaveURL(/\/ops/);
    expect(await menu(page)).toEqual(expect.arrayContaining(["Dashboard", "Partners", "Students", "Placement"]));
    await expect(page.getByRole("heading", { name: "Impact so far" })).toBeVisible();
  });

  test("Talk to Us leaves teacher feedback to the founders", async ({ page }) => {
    await go(page, "Talk to Us");
    await expect(page.getByText(/except feedback about teachers/)).toBeVisible();
  });

  test("placement page is read-only for ops", async ({ page }) => {
    await go(page, "Placement");
    await expect(page.getByRole("heading", { name: /Panaah ›/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Mark ready/ })).toHaveCount(0);
  });
});
