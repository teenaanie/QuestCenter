import { test, expect } from "@playwright/test";
import { signIn, go, stamp, openFolds } from "./helpers";

// Final-audit fixes (migration 0019): fixing a student's name and email,
// reopening a closed Talk to Us request, and who sees what.

test.describe("Student name and email", () => {
  test.describe.configure({ timeout: 150_000 });
  test("partner admin fixes a student's name, then puts it back; the email stays with TQC", async ({ page }) => {
    await signIn(page, "partner.panaah");
    await go(page, "Our students");
    await page.getByRole("link", { name: "Demo Student", exact: true }).click();
    const main = page.locator("main:visible");
    await expect(main.getByRole("heading", { name: "Name and email" })).toBeVisible();
    await openFolds(page);
    // The demo student has signed in, so only TQC can change their email.
    await expect(main.getByText("only TQC can change their email")).toBeVisible();

    const nameBox = main.getByLabel("Full name");
    await nameBox.fill("Demo Student E2E");
    await main.getByRole("button", { name: "Save name and email" }).click();
    await expect(main.getByText("Saved.")).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Demo Student E2E", level: 1 })).toBeVisible();

    // A changed email is refused with a clear message.
    await main.getByLabel("Email").fill("someone.else@example.org");
    await main.getByRole("button", { name: "Save name and email" }).click();
    await expect(main.getByText("already signed in, so only TQC can change their email").last()).toBeVisible();

    await page.reload();
    await main.getByLabel("Full name").fill("Demo Student");
    await main.getByRole("button", { name: "Save name and email" }).click();
    await expect(main.getByText("Saved.")).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Demo Student", level: 1 })).toBeVisible();
  });

  test("a partner viewer cannot change the name or email", async ({ page }) => {
    await signIn(page, "partner.viewer");
    await go(page, "Our students");
    await page.getByRole("link", { name: "Demo Student", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Demo Student", level: 1 })).toBeVisible();
    await expect(page.getByRole("button", { name: "Save name and email" })).toHaveCount(0);
  });
});

test.describe("Talk to Us", () => {
  test.describe.configure({ timeout: 150_000 });
  // Opt-in (TALK_E2E=1): it opens a real request and alerts ops and founders.
  // Clean up afterwards: requests whose subject ends "reopen check".
  test("a student reopens a conversation TQC closed", async ({ browser }) => {
    test.skip(!process.env.TALK_E2E, "Set TALK_E2E=1 to run: it writes a real request.");
    const subject = `${stamp()} reopen check`;
    const student = await browser.newPage();
    await signIn(student, "student");
    await go(student, "Talk to Us");
    await student.getByRole("button", { name: "+ Start a conversation" }).click();
    await student.locator('input[name="topic"][value="course"]').check();
    await student.getByRole("button", { name: "Next", exact: true }).click();
    await student.getByLabel("Subject").fill(subject);
    await student.getByLabel("Tell us more").fill("Automated test of reopening. Please ignore.");
    await student.getByRole("button", { name: "Send to TQC" }).click();
    await student.waitForURL(/\/student\/talk\/[0-9a-f-]{36}/);
    const id = student.url().match(/talk\/([0-9a-f-]{36})/)![1];

    const ops = await browser.newPage();
    await signIn(ops, "ops");
    ops.on("dialog", (d) => d.accept());
    await ops.goto(`/talk/${id}`);
    await ops.getByRole("button", { name: "Close", exact: true }).click();
    await expect(ops.getByText("Closed. Reopen it to reply.")).toBeVisible();

    await student.goto(`/student/talk/${id}`);
    await expect(student.getByText("This conversation is closed.")).toBeVisible();
    await student.getByRole("button", { name: "Reopen this conversation" }).click();
    // The page refreshes into the open conversation, with the reply box back.
    await expect(student.getByLabel("Your message")).toBeVisible();
    await expect(student.getByText("Waiting for TQC")).toBeVisible();
    await student.close();
    await ops.close();
  });

  test("the student note says TQC can see who answered", async ({ page }) => {
    await signIn(page, "student");
    await go(page, "Talk to Us");
    await expect(page.getByText("TQC's team can see who answered.").first()).toBeVisible();
  });
});

test.describe("Feedback forms for ops", () => {
  test("ops sees who answered each form; a teacher does not", async ({ page }) => {
    await signIn(page, "ops");
    await page.goto("/ops");
    const batchLink = page.locator("main:visible").getByRole("link", { name: "Sample Data Analytics 2026-27" }).first();
    const href = await batchLink.getAttribute("href");
    const batchId = href!.match(/batch\/([0-9a-f-]{36})/)![1];
    await page.goto(`/batch/${batchId}/feedback`);
    await expect(page.getByText("TQC's team can see who answered each form")).toBeVisible();
    if (await page.getByRole("heading", { level: 2 }).filter({ hasNotText: "Ask for feedback" }).count()) {
      await expect(page.getByText(/^Who answered \(\d+\)$/).first()).toBeVisible();
    }
  });

  test("a teacher's feedback page shows no names", async ({ page }) => {
    await signIn(page, "teacher.panaah");
    await page.getByRole("link", { name: "Sample Data Analytics 2026-27" }).first().click();
    await page.getByRole("link", { name: "Feedback", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Feedback", level: 1 })).toBeVisible();
    await expect(page.getByText(/Who answered/)).toHaveCount(0);
  });
});
