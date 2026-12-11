import { test, expect } from "@playwright/test";

// Pages that work without signing in, and the sign-in guard.
test.describe("Signed out", () => {
  test("staff pages send you to sign in", async ({ page }) => {
    await page.goto("/ops");
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
  });

  test("a wrong join link explains itself", async ({ page }) => {
    await page.goto("/join/zzzzzzzz");
    await expect(page.getByRole("heading", { name: "This join link isn't working" })).toBeVisible();
  });

  test("a wrong certificate code explains itself", async ({ page }) => {
    await page.goto("/verify/ZZZZZZZZZZ");
    await expect(page.getByRole("heading", { name: "No certificate found" })).toBeVisible();
  });

  test("test accounts refuse real email addresses", async ({ page }) => {
    await page.goto("/login");
    await page.getByText("Test accounts (prototype)").click();
    await page.getByLabel("Test account email").fill("someone@example.com");
    await page.getByLabel("Password").fill("whatever");
    await page.getByRole("button", { name: "Sign in to the test account" }).click();
    await expect(page.getByText(/Test accounts end in/)).toBeVisible();
  });
});
