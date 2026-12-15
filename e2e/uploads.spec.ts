import { test, expect } from "@playwright/test";
import { signIn, go, stamp, openFolds } from "./helpers";

// Each list has "+ Add" and "Upload list" buttons that open their forms in a dialog.
test.describe("Upload a list", () => {
  test("founder uploads contacts: good rows are added, bad rows are listed", async ({ page }) => {
    const name = `${stamp()} upload`;
    await signIn(page, "founder");
    await page.goto("/admin/partners");
    await page.getByRole("link", { name: "Sample NGO", exact: true }).first().click();
    const contacts = page.locator("section").filter({ has: page.getByRole("heading", { name: "2. Contacts" }) });
    await contacts.getByRole("button", { name: "Upload list" }).click();
    const dlg = page.getByRole("dialog", { name: "Upload a list of contacts" });
    await expect(dlg.getByRole("link", { name: "Download the template (CSV)" })).toHaveAttribute("download", "questconnect-contact-template.csv");
    // Columns in a different order, with a header, one good row and one without a phone or email.
    await dlg.getByLabel(/Or paste rows here/).fill(`email,name,phone,role,access\nup@example.org,${name},+91 90000 00098,Test,\n,No Way To Reach,,,`);
    await dlg.getByRole("button", { name: "Upload" }).click();
    await expect(dlg.getByRole("alert")).toContainText("1 of 2 contacts added. 1 not added: Row 2 (No Way To Reach)");
    await dlg.getByRole("button", { name: "Close" }).click();
    await openFolds(page);
    const row = page.getByRole("row").filter({ hasText: name });
    await expect(row).toContainText("90000 00098");
    // Clean up.
    page.once("dialog", (d) => d.accept());
    await row.getByRole("button", { name: "Edit" }).click();
    await page.getByRole("dialog", { name: "Edit contact" }).getByRole("button", { name: "Remove" }).click();
    await expect(page.getByRole("row").filter({ hasText: name })).toHaveCount(0);
  });

  test("a student list with only bad rows adds nobody and says why", async ({ page }) => {
    await signIn(page, "teacher.panaah");
    await page.getByRole("link", { name: "Open batch" }).first().click();
    await page.waitForURL(/\/batch\/[0-9a-f-]{36}$/);
    await page.getByRole("navigation", { name: "Batch actions" }).getByRole("link", { name: "Students", exact: true }).click();
    await page.waitForURL(/\/people$/);
    await page.getByRole("button", { name: "Upload list" }).click();
    const dlg = page.getByRole("dialog", { name: /Upload a list of students/ });
    await dlg.getByLabel(/Or paste rows here/).fill("name,email\nAsha Patil,not-an-email\n,");
    await dlg.getByRole("button", { name: "Upload" }).click();
    await expect(dlg.getByRole("alert")).toContainText("0 of 1 students added. 1 not added: Row 1 (Asha Patil)");
  });

  test("a partner viewer gets no Add or Upload buttons", async ({ page }) => {
    await signIn(page, "partner.viewer");
    await go(page, "Our organisation");
    await expect(page.getByRole("button", { name: "Upload list" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^\+ Add/ })).toHaveCount(0);
  });
});
