import { test, expect } from "@playwright/test";
import { signIn } from "./helpers";

// Long lists can be searched and filtered, and long choices (a student, a
// batch, a teacher) are picked by typing part of the name.
test.describe("Search on lists (founder)", () => {
  test.beforeEach(async ({ page }) => signIn(page, "founder"));

  test("students: search by part of a name, filter by partner, Previous / Next pages", async ({ page }) => {
    await page.goto("/students");
    const main = page.locator("main:visible").first();
    await main.getByRole("searchbox", { name: /Name or email/ }).fill("aart");
    await expect(page).toHaveURL(/q=aart/);
    await expect(main.getByRole("link", { name: "Aarti Patil" }).first()).toBeVisible();
    await expect(main.getByRole("link", { name: "Bhavesh Shaikh" })).toHaveCount(0);

    await page.goto("/students?status=all");
    await main.locator("form.list-filters").getByLabel("Partner").selectOption({ label: "Sample NGO" });
    await main.getByRole("button", { name: "Apply filters" }).click();
    await expect(page).toHaveURL(/partner=/);
    const partnerCells = main.locator("tbody tr td:nth-child(3)");
    await expect(partnerCells.first()).toHaveText("Sample NGO");
    expect(new Set(await partnerCells.allInnerTexts())).toEqual(new Set(["Sample NGO"]));

    // Students come 20 to a page: page 1 has Next but no Previous; page 2 shows 21–40 and has Previous.
    await page.goto("/students?status=all");
    const pager = main.getByRole("navigation", { name: "Pages" });
    await expect(pager.getByText(/^Showing 1–20/)).toBeVisible();
    await expect(main.locator("tbody tr")).toHaveCount(20);
    await expect(pager.getByRole("link", { name: /Previous/ })).toHaveCount(0);
    const firstName = await main.locator("tbody tr").first().innerText();
    await pager.getByRole("link", { name: /Next/ }).click();
    await expect(page).toHaveURL(/page=2/);
    await expect(pager.getByText(/^Showing 21–/)).toBeVisible();
    await expect(main.locator("tbody tr").first()).not.toHaveText(firstName);
    await pager.getByRole("link", { name: /Previous/ }).click();
    await expect(page).not.toHaveURL(/page=/);
    await expect(pager.getByText(/^Showing 1–20/)).toBeVisible();
  });

  test("other long lists come 10 to a page", async ({ page }) => {
    await page.goto("/teachers");
    const main = page.locator("main:visible").first();
    const rows = main.locator("tbody tr");
    await expect(rows.first()).toBeVisible();
    expect(await rows.count()).toBeLessThanOrEqual(10);
  });

  test("a search with no matches says so and can be cleared", async ({ page }) => {
    await page.goto("/students?q=zzzz-no-such-student");
    const main = page.locator("main:visible").first();
    await expect(main.getByText("No matches.")).toBeVisible();
    await main.getByRole("link", { name: "Clear the search." }).click();
    await expect(page).not.toHaveURL(/q=/);
  });

  test("teachers, partners and batches can be searched and filtered", async ({ page }) => {
    const main = page.locator("main:visible").first();
    await page.goto("/teachers");
    await main.getByRole("searchbox", { name: /Name or email/ }).fill("meena");
    await expect(main.getByRole("cell", { name: /Meena Teacher/ })).toBeVisible();
    await expect(main.getByRole("cell", { name: /Ravi Teacher/ })).toHaveCount(0);
    await page.goto("/teachers?kind=partner");
    await expect(main.getByRole("cell", { name: /Demo Teacher \(Partner\)/ })).toBeVisible();
    await expect(main.getByRole("cell", { name: /Meena Teacher/ })).toHaveCount(0);

    await page.goto("/admin/partners");
    await main.getByRole("searchbox", { name: /Partner name or city/ }).fill("pana");
    await expect(main.getByRole("link", { name: "Sample NGO", exact: true })).toBeVisible();
    await expect(main.getByRole("link", { name: "Sample Arts and Science College" })).toHaveCount(0);

    await page.goto("/admin/batches");
    await main.locator("form.list-filters").getByLabel("Programme").selectOption({ label: "TQDA-03" });
    await main.getByRole("button", { name: "Apply filters" }).click();
    await expect(main.getByRole("link", { name: "TQC Python Cohort 1" })).toBeVisible();
    await expect(main.getByRole("link", { name: "Sample Data Analytics 2026-27" })).toHaveCount(0);
  });

  test("Talk to Us inbox can be searched", async ({ page }) => {
    await page.goto("/talk?show=closed&q=zzzz-nothing");
    await expect(page.locator("main:visible").first().getByText("No matches.")).toBeVisible();
  });
});

test.describe("Search picker", () => {
  test("placement picks a student by typing, with the keyboard, and can't add without a choice", async ({ page }) => {
    await signIn(page, "placement");
    await page.goto("/placement/interviews");
    await page.getByRole("button", { name: "+ Add job interview" }).click();
    const dialog = page.getByRole("dialog", { name: "Add a job interview" });
    const box = dialog.getByRole("combobox", { name: "Student" });

    // No choice yet: the form refuses to send.
    await dialog.getByLabel("Company").fill("E2E Picker Check Ltd");
    await dialog.getByLabel("Date", { exact: true }).fill("2026-12-01");
    expect(await box.evaluate((el: HTMLInputElement) => el.validationMessage)).toContain("Choose from the list");

    // Type part of a name; the list narrows; arrow + Enter chooses.
    await box.fill("demo stu");
    await expect(dialog.getByRole("option", { name: /Demo Student/ })).toBeVisible();
    await expect(dialog.getByRole("option", { name: /Aarti Patil/ })).toHaveCount(0);
    await box.press("ArrowDown");
    await box.press("Enter");
    await expect(box).toHaveValue("Demo Student");
    await expect(dialog.getByRole("listbox")).toHaveCount(0);
    const id = await dialog.locator('input[type="hidden"][name="student"]').inputValue();
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(await box.evaluate((el: HTMLInputElement) => el.validationMessage)).toBe("");

    // Clearing empties the choice again. Nothing is saved: close the dialog.
    await dialog.getByRole("button", { name: "Clear Student" }).click();
    await expect(dialog.locator('input[type="hidden"][name="student"]')).toHaveValue("");
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(page.getByText("E2E Picker Check Ltd")).toHaveCount(0);
  });

  test("founder moves a student by picking the batch (dialog only, nothing saved)", async ({ page }) => {
    await signIn(page, "founder");
    await page.goto("/students?q=aarti");
    await page.getByRole("button", { name: "Move" }).first().click();
    const dialog = page.getByRole("dialog", { name: /Move Aarti Patil/ }).filter({ visible: true });
    const box = dialog.getByRole("combobox", { name: "New batch" });
    await box.fill("python");
    await dialog.getByRole("option", { name: /TQC Python Cohort 1/ }).click();
    await expect(box).toHaveValue("TQC Python Cohort 1");
    await dialog.getByRole("button", { name: "Close" }).click();
  });
});
