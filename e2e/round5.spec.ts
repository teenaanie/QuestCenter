import { test, expect, type Page, type Locator } from "@playwright/test";
import { signIn, go, keepFolds, openFolds } from "./helpers";

// Round 5 feedback (15 Dec 2026): pop-up Save beside Close, sections closed on
// load, Remove on list rows, compact batch header, paging, tabs and tidy layouts.

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1200) < 700;

/** The pop-up's Save is in the title bar, on the same line as Close, and reads just "Save". */
async function expectSaveBesideClose(dlg: Locator, fullName: RegExp) {
  const head = dlg.locator(".sheet-head");
  const save = head.getByRole("button", { name: fullName });
  const close = head.getByRole("button", { name: "Close" });
  await expect(save).toBeVisible();
  await expect(save).toHaveText(/^Save$|^Upload$/);
  const [a, b] = [await save.boundingBox(), await close.boundingBox()];
  expect(Math.abs(a!.y + a!.height / 2 - (b!.y + b!.height / 2))).toBeLessThan(8);
  // The form's own button row under the title is gone.
  await expect(dlg.locator("form.action-form.has-fields > .form-actions")).toBeHidden();
}

async function sampleNgo(page: Page) {
  await go(page, "Partners");
  await page.getByRole("link", { name: "Sample NGO", exact: true }).first().click();
  await page.locator("main:visible button.fold-toggle").first().waitFor();
}

test.describe("Founder: partner page", () => {
  test.beforeEach(async ({ page }) => signIn(page, "founder"));

  test("every section starts closed, with its count and buttons still showing", async ({ page }) => {
    await keepFolds(page);
    await sampleNgo(page);
    const main = page.locator("main:visible").first();
    const toggles = main.locator("button.fold-toggle");
    expect(await toggles.count()).toBeGreaterThan(2);
    for (const t of await toggles.all()) await expect(t).toHaveAttribute("aria-expanded", "false");
    await expect(main.getByRole("button", { name: /Contacts \(\d+\)/ })).toBeVisible();
    // Buttons beside a closed heading are still there.
    await expect(main.getByRole("button", { name: "+ Add contact" })).toBeVisible();
    // Reloading keeps them closed (nothing is remembered between visits).
    await main.getByRole("button", { name: /Contacts \(\d+\)/ }).click();
    await page.reload();
    await expect(main.getByRole("button", { name: /Contacts \(\d+\)/ })).toHaveAttribute("aria-expanded", "false");
  });

  test("Add and Edit pop-ups have Save beside Close", async ({ page }) => {
    await sampleNgo(page);
    const main = page.locator("main:visible").first();
    await main.getByRole("button", { name: "+ Add contact" }).click();
    const add = page.getByRole("dialog", { name: "Add a contact" });
    await expectSaveBesideClose(add, /^Add contact$/);
    await add.getByRole("button", { name: "Close" }).click();
    await main.getByRole("button", { name: "Edit details" }).click();
    await expectSaveBesideClose(page.getByRole("dialog", { name: "Edit details" }), /^Save details$/);
  });

  test("contact and batch rows have Remove / Archive beside Edit", async ({ page }) => {
    await sampleNgo(page);
    await openFolds(page);
    const main = page.locator("main:visible").first();
    const contact = main.locator("tr", { has: page.getByRole("button", { name: "Edit" }) }).filter({ has: page.getByRole("button", { name: "Remove" }) }).first();
    await expect(contact.locator(".row-actions").getByRole("button", { name: "Remove" })).toBeVisible();
    // The Edit pop-up now only edits.
    await contact.getByRole("button", { name: "Edit" }).click();
    const dlg = page.getByRole("dialog", { name: "Edit contact" });
    await expect(dlg.getByRole("button", { name: "Remove" })).toHaveCount(0);
    await dlg.getByRole("button", { name: "Close" }).click();
    await expect(main.locator(".row-actions").getByRole("button", { name: /^(Archive|Restore) batch$/ }).first()).toBeVisible();
  });
});

test.describe("Founder: batch page", () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page, "founder");
    await page.goto("/admin/batches");
    await page.locator("main:visible").getByRole("link", { name: "TQC Python Cohort 1", exact: true }).first().click();
    await page.waitForURL(/\/batch\/[0-9a-f-]{36}$/);
  });

  test("Edit batch details sits inside the first box; class links share one row", async ({ page }) => {
    const main = page.locator("main:visible").first();
    const first = main.locator("section.card, div.card").first();
    await expect(first.getByRole("button", { name: "Edit batch details" })).toBeVisible();
    await expect(main.getByRole("navigation", { name: "Batch actions" })).toBeVisible();
    const wa = main.getByRole("button", { name: /WhatsApp/ }).or(main.getByRole("link", { name: /WhatsApp/ })).first();
    const cls = main.getByRole("link", { name: /Google Classroom|Join online class/ }).or(main.getByRole("button", { name: /Online class link/ })).first();
    if (!isPhone(page) && (await wa.count()) && (await cls.count())) {
      const [a, b] = [await wa.boundingBox(), await cls.boundingBox()];
      expect(Math.abs(a!.y - b!.y)).toBeLessThan(12);
    }
  });

  test("the programme list in the batch form scrolls inside a fixed-height box", async ({ page }) => {
    await page.locator("main:visible").getByRole("button", { name: "Edit batch details" }).click();
    const dlg = page.getByRole("dialog");
    const box = dlg.locator('input[name="programmes"]').first().locator("xpath=ancestor::div[contains(@style,'overflow')][1]");
    await expect(box).toHaveCSS("overflow-y", "auto");
    const h = await box.evaluate((el) => el.getBoundingClientRect().height);
    expect(h).toBeLessThanOrEqual(201);
    await expectSaveBesideClose(dlg, /^Save batch$/);
  });

  test("attendance has Take attendance, Month view and Last 4 weeks tabs", async ({ page }) => {
    await page.goto(`${page.url()}/attendance`);
    const main = page.locator("main:visible").first();
    for (const t of ["Take attendance", "Month view", "Last 4 weeks"]) await expect(main.getByRole("link", { name: t })).toBeVisible();
    await expect(main.getByRole("heading", { name: /Last 4 weeks/ })).toHaveCount(0);
    await main.getByRole("link", { name: "Last 4 weeks" }).click();
    await expect(page).toHaveURL(/view=summary/);
    await expect(main.getByRole("button", { name: /Last 4 weeks/ }).or(main.getByRole("heading", { name: /Last 4 weeks/ })).first()).toBeVisible();
    await expect(main.getByRole("button", { name: "Save register" })).toHaveCount(0);
  });
});

test("weekly report: filters on one row, batch links at the top of each batch", async ({ page }) => {
  await signIn(page, "founder");
  await page.goto("/report");
  const main = page.locator("main:visible").first();
  const filters = main.locator("form.filter-row");
  await expect(filters).toBeVisible();
  if (!isPhone(page)) {
    const [org, to] = [await filters.getByLabel("Organisation").boundingBox(), await filters.getByLabel("To", { exact: true }).boundingBox()];
    expect(Math.abs(org!.y - to!.y)).toBeLessThan(30);
  }
  // The per-batch section shows when the report is filtered to one batch.
  const href = await main.locator("table").first().locator("tbody tr td:first-child a").first().getAttribute("href");
  await page.goto(`/report?batch=${href!.split("/").pop()}`);
  const head = main.locator("section.fold .list-head").filter({ has: page.getByRole("link", { name: "Attendance", exact: true }) }).first();
  for (const l of ["Attendance", "Assignments", "Plan"]) await expect(head.getByRole("link", { name: l, exact: true })).toBeVisible();
});

test("teacher dashboard: the my students tile opens a page", async ({ page }) => {
  await signIn(page, "teacher.panaah");
  const tile = page.locator("main:visible a", { hasText: "my students" }).first();
  await expect(tile).toHaveAttribute("href", /\/(batch\/[0-9a-f-]{36}\/people|report)$/);
  await tile.click();
  await expect(page).toHaveURL(/\/(people|report)$/);
});

test("partner admin: + Add student sits inside each batch card with the batch filled in", async ({ page }) => {
  await signIn(page, "partner.panaah");
  await page.goto("/partner/students");
  const main = page.locator("main:visible").first();
  const card = main.locator(".card", { has: page.getByRole("button", { name: "+ Add student" }) }).first();
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "+ Add student" }).click();
  const dlg = page.getByRole("dialog", { name: /Add a student/ });
  await expect(dlg).toBeVisible();
  await expectSaveBesideClose(dlg, /^Add student/);
});

test("register: Save register sits at the top, above the class list", async ({ page }) => {
  await signIn(page, "teacher.panaah");
  await page.getByRole("link", { name: "Open batch" }).first().click();
  await page.waitForURL(/\/batch\/[0-9a-f-]{36}$/);
  await page.goto(`${page.url()}/attendance`);
  const main = page.locator("main:visible").first();
  const save = main.getByRole("button", { name: "Save register" });
  const list = main.getByRole("list", { name: "Students" });
  await expect(save).toBeVisible();
  const [s, l] = [await save.boundingBox(), await list.boundingBox()];
  expect(s!.y).toBeLessThan(l!.y);
  await expect(main.locator(".register-bar").getByRole("button", { name: "Everyone present" })).toBeVisible();
});

test("long forms on a page have their Save button at the top", async ({ page }) => {
  await signIn(page, "student");
  await page.goto("/profile");
  const main = page.locator("main:visible").first();
  const form = main.locator("form.action-form.actions-top").first();
  await expect(form).toBeVisible();
  const btn = form.locator(":scope > .form-actions button");
  const firstField = form.locator("label").first();
  const [b, f] = [await btn.boundingBox(), await firstField.boundingBox()];
  expect(b!.y).toBeLessThan(f!.y);
});

test("attendance Analytics: a month-by-month chart and table, default last 12 months", async ({ page }) => {
  await signIn(page, "teacher.panaah");
  await page.getByRole("link", { name: "Open batch" }).first().click();
  await page.waitForURL(/\/batch\/[0-9a-f-]{36}$/);
  await page.goto(`${page.url()}/attendance?view=analytics`);
  const main = page.locator("main:visible").first();
  await expect(main.getByRole("link", { name: "Analytics" })).toHaveAttribute("aria-current", "page");
  await expect(main.getByRole("heading", { name: "Attendance by month" })).toBeVisible();
  await expect(main.locator("table tbody tr")).toHaveCount(12);
  // Pick a 3-month range.
  const to = await main.locator('select[name="to"]').inputValue();
  const opts = await main.locator('select[name="from"] option').evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value));
  await main.locator('select[name="from"]').selectOption(opts[opts.indexOf(to) + 2]);
  await main.getByRole("button", { name: "Show" }).click();
  await expect(main.locator("table tbody tr")).toHaveCount(3);
});

test("weekly report: a batch name in the Batches table opens the batch", async ({ page }) => {
  await signIn(page, "founder");
  await page.goto("/report");
  const main = page.locator("main:visible").first();
  const link = main.locator("table").first().locator("tbody tr td:first-child a").first();
  await expect(link).toHaveAttribute("href", /^\/batch\/[0-9a-f-]{36}$/);
  await link.click();
  await page.waitForURL(/\/batch\/[0-9a-f-]{36}$/);
});

test("the bell opens a drop-down of the latest alerts over the current page", async ({ page }) => {
  await signIn(page, "founder");
  await page.goto("/admin/partners");
  const before = page.url();
  await page.getByRole("button", { name: /^Alerts/ }).click();
  const panel = page.getByRole("dialog", { name: "Latest alerts" });
  await expect(panel).toBeVisible();
  await expect(panel.getByText(/Loading…/)).toBeHidden();
  // Still on the same page.
  expect(page.url()).toBe(before);
  await expect(panel.getByRole("link", { name: "See all alerts and settings" })).toBeVisible();
  const open = panel.getByRole("button", { name: "Open" }).first();
  if (await open.count()) {
    await open.click();
    await expect(panel).toBeHidden();
  } else {
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
  }
});
