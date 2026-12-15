import { test, expect } from "@playwright/test";
import { signIn, type Who } from "./helpers";

// Everyone sees who is signed in at the top: an initials button opens their
// details, "My profile" and Sign out.
const PEOPLE: [Who, RegExp, RegExp][] = [
  ["founder", /Founder/, /The Quest Center/],
  ["teacher.panaah", /Teacher/, /Sample NGO/],
  ["partner.panaah", /Partner admin/, /Sample NGO/],
  ["student", /Student/, /Sample NGO/],
];

for (const [who, role, org] of PEOPLE) {
  test(`header shows who is signed in (${who})`, async ({ page }) => {
    await signIn(page, who);
    const button = page.getByRole("button", { name: /Signed in as/ });
    await expect(button).toBeVisible();
    await button.click();
    const panel = page.getByRole("dialog", { name: "Signed in as" });
    await expect(panel).toBeVisible();
    await expect(panel.locator("dd").filter({ hasText: role })).toBeVisible();
    await expect(panel.locator("dd").filter({ hasText: org })).toBeVisible();
    await expect(panel.getByRole("link", { name: "My profile" })).toBeVisible();
    await expect(panel.getByRole("button", { name: "Sign out" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    // No sign-out footer any more.
    await expect(page.getByText(/^Signed in as /)).toHaveCount(0);
  });
}

test("sign out from the header", async ({ page }) => {
  await signIn(page, "placement");
  await page.getByRole("button", { name: /Signed in as/ }).click();
  await page.getByRole("dialog", { name: "Signed in as" }).getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL(/\/login/);
});

test("a teacher updates their own profile and puts it back", async ({ page }) => {
  await signIn(page, "teacher.tqc");
  await page.getByRole("button", { name: /Signed in as/ }).click();
  await page.getByRole("dialog", { name: "Signed in as" }).getByRole("link", { name: "My profile" }).click();
  await expect(page.getByRole("heading", { name: "My profile" })).toBeVisible();
  await expect(page.getByText("Demo Teacher (TQC)").first()).toBeVisible();
  const city = page.getByLabel("City");
  const before = await city.inputValue();
  await city.fill("E2E City");
  await page.getByRole("button", { name: "Save my profile" }).click();
  await expect(page.getByText("Your profile is saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("City")).toHaveValue("E2E City");
  await page.getByLabel("City").fill(before);
  await page.getByRole("button", { name: "Save my profile" }).click();
  await expect(page.getByText("Your profile is saved.")).toBeVisible();
});

test("a bad phone number is refused kindly", async ({ page }) => {
  await signIn(page, "ops");
  await page.goto("/profile");
  const phone = page.getByLabel("Mobile");
  const before = await phone.inputValue();
  await phone.fill("12345");
  await page.getByRole("button", { name: "Save my profile" }).click();
  await expect(page.getByText(/mobile number/i)).toBeVisible();
  expect(before).toBeDefined();
});

test("a student's My profile is their My details", async ({ page }) => {
  await signIn(page, "student");
  await page.goto("/profile");
  await expect(page).toHaveURL(/\/student\/profile/);
});
