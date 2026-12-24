import { test, expect } from "@playwright/test";
import { signIn, menu, go, stamp, openFolds } from "./helpers";

// Journey 5: the founder sets up partners, batches, teachers and students, and
// sees the impact numbers for the funder.
test.describe("Founder", () => {
  test.beforeEach(async ({ page }) => signIn(page, "founder"));

  test("menu follows the founder's journey", async ({ page }) => {
    await expect(page).toHaveURL(/\/ops/);
    const items = await menu(page);
    for (const label of ["Dashboard", "All partners", "All batches", "Teachers", "Students", "Talk to Us", "Ready students", "Job interviews and offers", "Reports", "Programmes", "Feedback templates", "TQC staff", "Settings"]) {
      expect(items).toContain(label);
    }
  });

  test("dashboard shows the impact numbers", async ({ page }) => {
    await expect(page.getByRole("heading", { name: "Impact so far" })).toBeVisible();
    await expect(page.getByText("students trained")).toBeVisible();
    await expect(page.getByText("average monthly salary")).toBeVisible();
  });

  test("partner page walks details, contacts (with portal access), teachers and batches", async ({ page }) => {
    await page.goto("/admin/partners");
    await page.getByRole("link", { name: "Sample NGO", exact: true }).first().click();
    await page.waitForURL(/\/admin\/partners\/[0-9a-f-]{36}/);
    for (const h of ["1. Details", "2. Contacts", "3. Teachers", "4. Batches"]) {
      await expect(page.getByRole("heading", { name: h })).toBeVisible();
    }
    await openFolds(page);
    // People who sign in for the partner are contacts with portal access; there's no separate list.
    await expect(page.getByRole("heading", { name: /People who sign in/ })).toHaveCount(0);
    await expect(page.getByRole("columnheader", { name: "Portal access" })).toBeVisible();
    const admin = page.getByRole("row").filter({ hasText: "Demo Partner Admin" });
    await expect(admin).toContainText("Admin");
    await expect(admin).toContainText("Signed in");
    await expect(page.getByText("Sample Data Analytics 2026-27").first()).toBeVisible();
  });

  test("adds a contact with a phone number, then removes it", async ({ page }) => {
    const name = `${stamp()} contact`;
    await go(page, "Partners");
    await page.getByRole("link", { name: "Sample NGO", exact: true }).first().click();
    // The form opens from the list's Add button, not under the list.
    await page.getByRole("button", { name: "+ Add contact" }).click();
    const form = page.getByRole("dialog", { name: "Add a contact" });
    await form.getByLabel("Name").fill(name);
    // A wrong number is explained and the typing is kept.
    await form.getByLabel("Mobile").fill("12345");
    await form.getByRole("button", { name: "Add contact" }).click();
    await expect(form.getByRole("alert")).toContainText(/10-digit/);
    await expect(form.getByLabel("Name")).toHaveValue(name);
    await form.getByLabel("Mobile").fill("+91-90000-00099");
    await form.getByRole("button", { name: "Add contact" }).click();
    await openFolds(page);
    const row = page.getByRole("row").filter({ hasText: name });
    await expect(row).toBeVisible();
    await expect(row).toContainText("90000 00099");
    await expect(form).toBeHidden();
    page.once("dialog", (d) => d.accept());
    // Remove sits on the row, beside Edit.
    await row.getByRole("button", { name: "Remove" }).click();
    await expect(page.getByRole("row").filter({ hasText: name })).toHaveCount(0);
  });

  test("gives a contact viewer access, then removes them and their sign-in", async ({ page }) => {
    const name = `${stamp()} access`;
    const email = `e2e-access-${Date.now()}@example.org`;
    await page.goto("/admin/partners");
    await page.getByRole("link", { name: "Sample NGO", exact: true }).first().click();
    await page.getByRole("button", { name: "+ Add contact" }).click();
    const form = page.getByRole("dialog", { name: "Add a contact" });
    await form.getByLabel("Name").fill(name);
    // Access without an email is explained.
    await form.getByLabel(/^Portal access/).selectOption("viewer");
    await form.getByLabel("Mobile").fill("90000 00097");
    await form.getByRole("button", { name: "Add contact" }).click();
    await expect(form.getByRole("alert")).toContainText(/email/);
    await form.getByLabel("Email", { exact: true }).fill(email);
    await form.getByRole("button", { name: "Add contact" }).click();
    await openFolds(page);
    const row = page.getByRole("row").filter({ hasText: name });
    await expect(row).toContainText("Viewer");
    await expect(row).toContainText("Not signed in yet");
    // Removing them also takes away their sign-in.
    page.once("dialog", (d) => { expect(d.message()).toContain("no longer be able to sign in"); void d.accept(); });
    // Remove sits on the row, beside Edit.
    await row.getByRole("button", { name: "Remove" }).click();
    await expect(page.getByRole("row").filter({ hasText: name })).toHaveCount(0);
  });

  test("feedback templates: edit form is filled in, saves, and refuses a bad question", async ({ page }) => {
    await go(page, "Feedback templates");
    const card = page.getByRole("region", { name: "Course check-in" });
    await card.getByRole("button", { name: "Edit" }).click();
    const dlg = page.getByRole("dialog", { name: 'Edit "Course check-in"' });
    await expect(dlg.getByLabel("Questions, one per line")).toHaveValue(/^\? How is the pace\? \| Too slow \| Just right \| Too fast$/m);
    await dlg.getByRole("button", { name: "Save template" }).click();
    await expect(page.getByText("Saved. New forms will use this version.").filter({ visible: true })).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: "+ Add template" }).click();
    const add = page.getByRole("dialog", { name: "Add a feedback template" });
    await add.getByLabel("Title").fill("Should not be saved");
    await add.getByLabel("Questions, one per line").fill("? Pick one | Only option");
    await add.getByRole("button", { name: "Add template" }).click();
    await expect(add.getByText(/a choice needs 2 to 6 options/)).toBeVisible();
  });

  test("two people editing the same template: the second is told to reload", async ({ page, browser }) => {
    const other = await (await browser.newContext()).newPage();
    await signIn(other, "founder");
    for (const p of [page, other]) {
      await p.goto("/admin/feedback-templates");
      await p.getByRole("region", { name: "Module feedback" }).getByRole("button", { name: "Edit" }).click();
    }
    await page.getByRole("dialog", { name: 'Edit "Module feedback"' }).getByRole("button", { name: "Save template" }).click();
    await expect(page.getByText("Saved. New forms will use this version.").filter({ visible: true })).toBeVisible({ timeout: 20_000 });
    await other.getByRole("dialog", { name: 'Edit "Module feedback"' }).getByRole("button", { name: "Save template" }).click();
    await expect(other.getByText(/Someone else changed this template at \d\d:\d\d since you opened it/)).toBeVisible({ timeout: 20_000 });
    await other.context().close();
  });

  test("programmes, teachers, students and placement pages load", async ({ page }) => {
    await go(page, "Programmes");
    await expect(page.getByRole("heading", { name: /TQDA-01/ })).toBeVisible();
    await go(page, "Teachers");
    await expect(page.getByRole("heading", { name: "Teachers", level: 1 })).toBeVisible();
    await expect(page.getByText("Demo Teacher (Partner)").first()).toBeVisible();
    await go(page, "Students");
    await expect(page.getByRole("heading", { name: "Students", level: 1 })).toBeVisible();
    await page.locator("main:visible").first().getByRole("searchbox", { name: /Name or email/ }).fill("Demo Student");
    await expect(page).toHaveURL(/q=Demo/);
    await expect(page.getByRole("link", { name: "Demo Student" })).toBeVisible();
    await page.goto("/placement");
    await expect(page.getByRole("heading", { name: /Sample NGO ›/ })).toBeVisible();
  });

  test("sees feedback about teachers in Talk to Us", async ({ page }) => {
    await go(page, "Talk to Us");
    await expect(page.getByText(/including feedback about teachers, which only founders see/)).toBeVisible();
  });

  test("partner page shows About, website and Maps links; a contact gets a Maps link", async ({ page }) => {
    const name = `${stamp()} maps contact`;
    await page.goto("/admin/partners");
    await page.getByRole("link", { name: "Sample NGO", exact: true }).first().click();
    await page.waitForURL(/\/admin\/partners\/[0-9a-f-]{36}/);
    await openFolds(page);
    await expect(page.locator("p").filter({ hasText: /Sample partner for the QuestConnect demo/ })).toBeVisible();
    const maps = page.getByRole("link", { name: "Open in Maps ↗" }).first();
    await expect(maps).toHaveAttribute("href", /google\.com\/maps/);
    await expect(maps).toHaveAttribute("target", "_blank");
    await expect(page.getByRole("link", { name: "Website ↗" })).toHaveAttribute("href", "https://example.org/sample-ngo");
    await expect(page.getByText(/Class location: Training room, Sample NGO centre/)).toBeVisible();
    // A contact's Maps link: a non-Google link is explained, a Google one is saved.
    await page.getByRole("button", { name: "+ Add contact" }).click();
    const form = page.getByRole("dialog", { name: "Add a contact" });
    await form.getByLabel("Name").fill(name);
    await form.getByLabel("Mobile").fill("90000 00095");
    await form.getByLabel("Google Maps link (optional)").fill("https://example.org/where");
    await form.getByRole("button", { name: "Add contact" }).click();
    await expect(form.getByRole("alert")).toContainText(/Google Maps link/);
    await form.getByLabel("Google Maps link (optional)").fill("https://maps.app.goo.gl/e2eSample");
    await form.getByRole("button", { name: "Add contact" }).click();
    const row = page.getByRole("row").filter({ hasText: name });
    await expect(row.getByRole("link", { name: "Open in Maps ↗" })).toHaveAttribute("href", "https://maps.app.goo.gl/e2eSample");
    // Clean up.
    page.once("dialog", (d) => d.accept());
    // Remove sits on the row, beside Edit.
    await row.getByRole("button", { name: "Remove" }).click();
    await expect(page.getByRole("row").filter({ hasText: name })).toHaveCount(0);
  });

  test("programmes have an About text and web page field", async ({ page }) => {
    await go(page, "Programmes");
    await expect(page.locator("p").filter({ hasText: /A first course in working with data/ })).toBeVisible();
    await page.getByRole("button", { name: "Edit" }).first().click();
    const dlg = page.getByRole("dialog", { name: /^Edit TQDA-/ });
    await expect(dlg.getByLabel(/About the course/)).not.toHaveValue("");
    await expect(dlg.getByLabel(/Course web page/)).toBeVisible();
    await dlg.getByRole("button", { name: "Close" }).click();
  });
});

test("founder edits a batch from its own page; class times add and remove; programme link", async ({ page }) => {
  await signIn(page, "founder");
  await page.goto("/admin/batches");
  await page.locator("main:visible").getByRole("link", { name: "TQC Python Cohort 1", exact: true }).first().click();
  await page.waitForURL(/\/batch\/[0-9a-f-]{36}$/);
  const main = page.locator("main:visible").first();
  // Next classes never fall before the batch starts (29 Dec 2026): today is earlier.
  const next = main.getByText(/^Next classes/).first();
  if (await next.count()) await expect(next).not.toContainText(/\b(1[5-9]|2[0-8]) Dec 2026/);
  await expect(main.getByRole("link", { name: /Edit programme and modules/ })).toHaveAttribute("href", /\/programmes#programme-/);
  await main.getByRole("button", { name: "Edit batch details" }).click();
  const dlg = page.getByRole("dialog");
  await expect(dlg.getByText("Weekly class times")).toBeVisible();
  const days = dlg.getByLabel(/^Class \d+ day$/);
  const before = await days.count();
  await dlg.getByRole("button", { name: "+ Add another class time" }).click();
  await expect(days).toHaveCount(before + 1);
  await dlg.getByRole("button", { name: `Remove class time ${before + 1}` }).click();
  await expect(days).toHaveCount(before);
  // Programmes are tick boxes now; the batch's own are ticked.
  await expect(dlg.getByText("Programmes (tick one or more)")).toBeVisible();
  expect(await dlg.locator('input[name="programmes"]:checked').count()).toBeGreaterThan(0);
  // Saving without changes keeps every saved class day on screen (it used to go blank).
  const daysBefore = await days.evaluateAll((els) => els.map((e) => (e as HTMLSelectElement).value));
  await dlg.getByRole("button", { name: "Save batch" }).click();
  await expect(dlg).toBeHidden();
  // Reopen, as a person would: every saved day is still there.
  await main.getByRole("button", { name: "Edit batch details" }).click();
  await expect.poll(() => page.getByRole("dialog").getByLabel(/^Class \d+ day$/).evaluateAll((els) => els.map((e) => (e as HTMLSelectElement).value))).toEqual(daysBefore);
  expect(daysBefore.every((d) => d !== "")).toBe(true);

  // A second programme: tick one more, save, then take it off again with Remove from this batch.
  const again = page.getByRole("dialog");
  const extra = again.locator('input[name="programmes"]:not(:checked)').first();
  const extraLabel = (await extra.locator("xpath=..").innerText()).trim();
  const extraCode = extraLabel.split(":")[0];
  await extra.check();
  await again.getByRole("button", { name: "Save batch" }).click();
  await expect(again).toBeHidden();
  await expect(main.getByRole("heading", { name: /^Programmes \(2\)/ })).toBeVisible();
  await main.getByRole("heading", { name: new RegExp(`^${extraCode} ·`) }).locator("xpath=..").getByRole("button", { name: "Remove from this batch" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove programme" }).click();
  await expect(main.getByRole("heading", { name: /^Programmes \(2\)/ })).toHaveCount(0);
  await expect(main.getByRole("heading", { name: "Programme", exact: true })).toBeVisible();
});

test("founder sees the Claude credit fields and status in Settings", async ({ page }) => {
  await signIn(page, "founder");
  await page.goto("/admin/settings");
  await expect(page.getByText("Claude account credit")).toBeVisible();
  await expect(page.getByText("Warn me when about this much is left")).toBeVisible();
  // Nothing is saved here: the real balance is the founder's to enter.
  await expect(page.getByText(/Credit isn.t tracked yet|Claude credit left: about/)).toBeVisible();
});
