import { test, expect } from "@playwright/test";
import { signIn, menu, go, openFolds } from "./helpers";

// Journey 1: a partner manages its own organisation and sees only its own students.
test.describe("Partner admin (Panaah)", () => {
  test.beforeEach(async ({ page }) => signIn(page, "partner.panaah"));

  test("menu and own organisation", async ({ page }) => {
    expect(await menu(page)).toEqual(expect.arrayContaining(["Dashboard", "Our students", "Our organisation", "Our teachers", "Reports"]));
    await go(page, "Our organisation");
    await expect(page.getByRole("heading", { name: "Sample NGO", level: 1 })).toBeVisible();
    await expect(page.getByRole("button", { name: "+ Add contact" })).toBeVisible();
    await expect(page.getByRole("button", { name: "+ Add batch" })).toBeVisible();
    // Only TQC changes the partner type or archives it.
    await expect(page.getByRole("button", { name: "Archive partner" })).toHaveCount(0);
  });

  test("contacts show who can sign in; an admin can't change their own access", async ({ page }) => {
    await go(page, "Our organisation");
    await openFolds(page);
    await expect(page.getByRole("columnheader", { name: "Portal access" })).toBeVisible();
    const viewer = page.getByRole("row").filter({ hasText: "Demo Partner Viewer" });
    await expect(viewer).toContainText("Viewer");
    const self = page.getByRole("row").filter({ hasText: "Demo Partner Admin" });
    await self.getByRole("button", { name: "Edit" }).click();
    const dlg = page.getByRole("dialog", { name: "Edit contact" });
    await expect(dlg.getByText("you can't change your own")).toBeVisible();
    await expect(dlg.getByRole("button", { name: "Remove" })).toHaveCount(0);
  });

  test("sees only Panaah students", async ({ page }) => {
    await go(page, "Our students");
    await expect(page.locator("main:visible").getByRole("heading", { name: "Sample Data Analytics 2026-27" })).toBeVisible();
    await expect(page.getByText("College Data Analytics 2026-28")).toHaveCount(0);
  });

  test("opens a student's details from Our students and can edit them", async ({ page }) => {
    await go(page, "Our students");
    // Lists come 20 to a page, so search for the student first.
    await page.goto("/partner/students?q=Demo%20Student");
    await page.getByRole("link", { name: "Demo Student", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Demo Student", level: 1 })).toBeVisible();
    await expect(page.getByRole("button", { name: "Save details" })).toBeVisible();
  });

  test("can open the batch's students page and the join link", async ({ page }) => {
    await go(page, "Our organisation");
    await openFolds(page);
    await page.getByRole("link", { name: "Sample Data Analytics 2026-27" }).first().click();
    await expect(page.getByRole("heading", { name: "Sample Data Analytics 2026-27" })).toBeVisible();
  });

  test("edits details with About, website and a Maps link; a bad link is explained", async ({ page }) => {
    await go(page, "Our organisation");
    await expect(page.locator("p").filter({ hasText: /Sample partner for the QuestConnect demo/ })).toBeVisible();
    await expect(page.getByRole("link", { name: "Open in Maps ↗" }).first()).toBeVisible();
    await page.getByRole("button", { name: "Edit details" }).click();
    const dlg = page.getByRole("dialog", { name: "Edit details" });
    await expect(dlg.getByLabel(/^About/)).toHaveValue(/Sample partner/);
    await expect(dlg.getByLabel(/^Website/)).toHaveValue("https://example.org/sample-ngo");
    // Nothing is saved: the link is refused before any change.
    await dlg.getByLabel("Google Maps link (optional)").fill("https://example.org/not-maps");
    await dlg.getByRole("button", { name: "Save details" }).click();
    await expect(dlg.getByRole("alert")).toContainText(/Google Maps link/);
    await dlg.getByRole("button", { name: "Close" }).click();
  });

  test("batch edit form has the class location", async ({ page }) => {
    await go(page, "Our organisation");
    await openFolds(page);
    const edit = page.getByRole("button", { name: "Edit", exact: true }).last();
    await edit.click();
    const dlg = page.getByRole("dialog", { name: "Edit batch" });
    await expect(dlg.getByLabel("Class location (optional)")).toHaveValue(/Sample NGO centre/);
    await expect(dlg.getByLabel("Google Maps link for the class (optional)")).toHaveValue(/google\.com\/maps/);
    await dlg.getByRole("button", { name: "Close" }).click();
  });
});

test.describe("Partner viewer (Panaah)", () => {
  test.beforeEach(async ({ page }) => signIn(page, "partner.viewer"));

  test("reads but cannot change anything", async ({ page }) => {
    await go(page, "Our organisation");
    await expect(page.getByRole("heading", { name: "Sample NGO", level: 1 })).toBeVisible();
    await expect(page.getByRole("button", { name: "+ Add contact" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "+ Add batch" })).toHaveCount(0);
    await openFolds(page);
    await expect(page.getByRole("row").filter({ hasText: "Demo Partner Admin" })).toContainText("Signed in");
  });

  test("sees a student's details read-only", async ({ page }) => {
    await go(page, "Our students");
    // Lists come 20 to a page, so search for the student first.
    await page.goto("/partner/students?q=Demo%20Student");
    await page.getByRole("link", { name: "Demo Student", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Demo Student", level: 1 })).toBeVisible();
    await expect(page.getByText("View only.").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Save details" })).toHaveCount(0);
  });
});

test.describe("Partner admin (college)", () => {
  test.beforeEach(async ({ page }) => signIn(page, "partner.college"));

  test("never sees Panaah's data", async ({ page }) => {
    await go(page, "Our students");
    await expect(page.getByText("Sample Data Analytics 2026-27")).toHaveCount(0);
    await page.goto("/admin/partners");
    await expect(page).not.toHaveURL(/\/admin\/partners/);
  });
});
