import { test, expect } from "@playwright/test";
import { signIn, menu, go, stamp } from "./helpers";

// Journey 5: the founder sets up partners, batches, teachers and students, and
// sees the impact numbers for the funder.
test.describe("Founder", () => {
  test.beforeEach(async ({ page }) => signIn(page, "founder"));

  test("menu follows the founder's journey", async ({ page }) => {
    await expect(page).toHaveURL(/\/ops/);
    const items = await menu(page);
    for (const label of ["Dashboard", "Partners", "Teachers", "Students", "Batches", "Programmes", "Placement", "Talk to Us", "Reports", "Settings"]) {
      expect(items).toContain(label);
    }
  });

  test("dashboard shows the impact numbers", async ({ page }) => {
    await expect(page.getByRole("heading", { name: "Impact so far" })).toBeVisible();
    await expect(page.getByText("students trained")).toBeVisible();
    await expect(page.getByText("average monthly salary")).toBeVisible();
  });

  test("partner page walks details, contacts, teachers, people and batches", async ({ page }) => {
    await go(page, "Partners");
    await page.getByRole("link", { name: "Panaah", exact: true }).first().click();
    await page.waitForURL(/\/admin\/partners\/[0-9a-f-]{36}/);
    for (const h of ["1. Details", "2. Contacts", "3. Teachers"]) {
      await expect(page.getByRole("heading", { name: h })).toBeVisible();
    }
    await expect(page.getByRole("heading", { name: /People who sign in/ })).toBeVisible();
    await expect(page.getByText("Panaah Data Analytics 2026-27").first()).toBeVisible();
  });

  test("adds a contact with a phone number, then removes it", async ({ page }) => {
    const name = `${stamp()} contact`;
    await go(page, "Partners");
    await page.getByRole("link", { name: "Panaah", exact: true }).first().click();
    await page.getByText("Add a contact").click();
    const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Add contact" }) });
    await form.getByLabel("Name").fill(name);
    // A wrong number is explained and the typing is kept.
    await form.getByLabel("Mobile").fill("12345");
    await form.getByRole("button", { name: "Add contact" }).click();
    await expect(form.getByRole("alert")).toContainText(/10-digit/);
    await expect(form.getByLabel("Name")).toHaveValue(name);
    await form.getByLabel("Mobile").fill("+91-90000-00099");
    await form.getByRole("button", { name: "Add contact" }).click();
    const row = page.getByRole("row").filter({ hasText: name });
    await expect(row).toBeVisible();
    await expect(row).toContainText("90000 00099");
    page.once("dialog", (d) => d.accept());
    await row.getByText("Edit").click();
    await row.getByRole("button", { name: "Remove" }).click();
    await expect(page.getByRole("row").filter({ hasText: name })).toHaveCount(0);
  });

  test("programmes, teachers, students and placement pages load", async ({ page }) => {
    await go(page, "Programmes");
    await expect(page.getByRole("heading", { name: /TQDA-01/ })).toBeVisible();
    await go(page, "Teachers");
    await expect(page.getByRole("heading", { name: "Teachers", level: 1 })).toBeVisible();
    await expect(page.getByText("Demo Teacher (Panaah)").first()).toBeVisible();
    await go(page, "Students");
    await page.getByLabel("Name or email").fill("Demo Student");
    await page.getByRole("button", { name: "Search" }).click();
    await expect(page.getByRole("link", { name: "Demo Student" })).toBeVisible();
    await go(page, "Placement");
    await expect(page.getByRole("heading", { name: /Panaah ›/ })).toBeVisible();
  });

  test("sees feedback about teachers in Talk to Us", async ({ page }) => {
    await go(page, "Talk to Us");
    await expect(page.getByText(/including feedback about teachers, which only founders see/)).toBeVisible();
  });
});
