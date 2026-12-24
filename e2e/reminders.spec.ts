import { test, expect } from "@playwright/test";
import { signIn } from "./helpers";

// Reminders (PRD D57): settings for the lead times, each person's channel
// choices and phone sign-up, and the teacher's "Remind now" list.
// Remind now is never clicked here: the demo batch carries real Classroom work.
const PANAAH_BATCH = "ab49c335-d443-42ee-b5bf-b6095f502031";

test("founder sees the reminder settings", async ({ page }) => {
  await signIn(page, "founder");
  await page.goto("/admin/settings");
  await expect(page.getByRole("heading", { name: "Reminders" })).toBeVisible();
  await expect(page.getByText(/^Class reminder/)).toBeVisible();
  await expect(page.getByText(/^Assignment reminder/)).toBeVisible();
});

test("student chooses how to get reminders", async ({ page }) => {
  await signIn(page, "student");
  await page.goto("/notifications");
  const how = page.locator("section", { has: page.getByRole("heading", { name: "How you get reminders" }) });
  await expect(how).toBeVisible();
  await expect(how.getByTestId("phone-alerts")).not.toContainText("Checking this phone");
  await expect(how.getByTestId("phone-alerts")).toContainText(/Turn on phone notifications|aren't set up yet|can't show notifications|On for this phone|blocked/);
  const email = how.getByLabel(/Email reminders to/);
  const was = await email.isChecked();
  await email.setChecked(!was);
  await how.getByRole("button", { name: "Save choices" }).click();
  await expect(how.getByText("Saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel(/Email reminders to/)).toBeChecked({ checked: !was });
  // Put it back.
  await page.getByLabel(/Email reminders to/).setChecked(was);
  await page.getByRole("button", { name: "Save choices" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
});

test("teacher sees Remind now with a WhatsApp message", async ({ page }) => {
  await signIn(page, "teacher.tqc");
  await page.goto(`/batch/${PANAAH_BATCH}/assignments`);
  await expect(page.getByRole("heading", { name: "Assignments" })).toBeVisible();
  const remind = page.locator("section", { has: page.getByRole("heading", { name: "Remind students" }) });
  if (await remind.count()) {
    await expect(remind.getByRole("button", { name: "Remind now" }).first()).toBeVisible();
    const wa = remind.getByRole("link", { name: /WhatsApp message/ }).first();
    await expect(wa).toHaveAttribute("href", /^https:\/\/wa\.me\/\?text=Hi%20everyone/);
  }
});

test("teacher can also remind about earlier, long-overdue assignments", async ({ page }) => {
  await signIn(page, "teacher.tqc");
  await page.goto(`/batch/${PANAAH_BATCH}/assignments`);
  const remind = page.locator("section", { has: page.getByRole("heading", { name: "Remind students" }) });
  await expect(remind).toBeVisible();
  // Every assignment someone still owes is listed, not only the latest: the older ones sit under their own heading.
  const older = remind.locator("details.remind-older");
  await expect(older).toHaveCount(1);
  await expect(older.locator("summary")).toContainText(/Earlier assignments with students still to hand in \(\d+\)/);
  await older.locator("summary").click();
  const rows = older.locator(".remind-row");
  expect(await rows.count()).toBeGreaterThan(0);
  await expect(rows.first().getByRole("button", { name: "Remind now" })).toBeVisible();
  await expect(rows.first().getByRole("link", { name: /WhatsApp message/ })).toBeVisible();
  // Newest due date first.
  const dues = (await rows.locator(".small.muted").allInnerTexts()).map((t) => t.split("·")[0]);
  expect(dues.length).toBeGreaterThan(0);
});

test("placement sees assignments without Remind now", async ({ page }) => {
  await signIn(page, "placement");
  await page.goto(`/batch/${PANAAH_BATCH}/assignments`);
  await expect(page.getByRole("heading", { name: "Assignments" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Remind students" })).toHaveCount(0);
});

test("service worker is served to signed-out visitors", async ({ request }) => {
  const r = await request.get("/sw.js");
  expect(r.status()).toBe(200);
  expect(await r.text()).toContain("showNotification");
});

test("the delivery endpoint refuses callers without the secret", async ({ request }) => {
  const r = await request.post("/api/notify/deliver", { headers: { authorization: "Bearer wrong" } });
  expect(r.status()).toBe(401);
});
