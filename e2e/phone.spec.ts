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
