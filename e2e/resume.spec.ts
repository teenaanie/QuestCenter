import { test, expect, type Page } from "@playwright/test";
import { signIn } from "./helpers";

// Students upload a resume on My details; their teacher, placement, ops and
// founders can open it; another partner cannot. Leaves a sample resume on the
// demo student for demos.
const PANAAH_BATCH = "ab49c335-d443-42ee-b5bf-b6095f502031";
const pdf = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
let studentId = "";

async function upload(page: Page, name: string, buffer: Buffer) {
  await page.goto("/student/profile");
  const section = page.locator("section", { has: page.getByRole("heading", { name: "My resume" }) });
  await section.locator('input[type="file"]').setInputFiles({ name, mimeType: "application/pdf", buffer });
  await section.getByRole("button", { name: /Upload resume|Replace resume/ }).click();
  return section;
}

test.describe.configure({ mode: "serial" });
test.describe("Resume", () => {
  test("student uploads, refuses a fake PDF, and can open their own", async ({ page }) => {
    await signIn(page, "student");
    const bad = await upload(page, "photo.pdf", png);
    await expect(bad.getByText(/Upload a PDF or Word file/)).toBeVisible();
    const s = await upload(page, "Demo Student resume.pdf", pdf);
    await expect(s.getByText(/Resume saved/)).toBeVisible();
    await page.reload();
    const link = page.getByRole("link", { name: /Demo Student resume\.pdf/ });
    await expect(link).toBeVisible();
    studentId = ((await link.getAttribute("href")) ?? "").split("/").pop() ?? "";
    expect(studentId).toMatch(/^[0-9a-f-]{36}$/);
    const r = await page.request.get(`/api/resume/${studentId}`);
    expect(r.status()).toBe(200);
    expect(r.headers()["content-type"]).toContain("pdf");
  });

  test("the student's teacher sees it in the batch list and can open it", async ({ page }) => {
    await signIn(page, "teacher.panaah");
    await page.goto(`/batch/${PANAAH_BATCH}/people`);
    await expect(page.getByRole("columnheader", { name: "Resume" })).toBeVisible();
    await expect(page.locator(`a[href="/api/resume/${studentId}"]`)).toBeVisible();
    expect((await page.request.get(`/api/resume/${studentId}`)).status()).toBe(200);
  });

  test("placement sees it on the student page", async ({ page }) => {
    await signIn(page, "placement");
    await page.goto(`/placement/student/${studentId}`);
    await expect(page.getByRole("link", { name: /View resume/ })).toBeVisible();
    expect((await page.request.get(`/api/resume/${studentId}`)).status()).toBe(200);
  });

  test("the founder sees it on the student's details page", async ({ page }) => {
    await signIn(page, "founder");
    await page.goto(`/students/${studentId}/details`);
    await expect(page.getByRole("link", { name: /View resume/ })).toBeVisible();
  });

  test("another partner cannot open it", async ({ page }) => {
    await signIn(page, "partner.college");
    expect((await page.request.get(`/api/resume/${studentId}`)).status()).toBe(404);
  });

  test("the student can remove it and upload again", async ({ page }) => {
    await signIn(page, "student");
    await page.goto("/student/profile");
    page.once("dialog", (d) => void d.accept());
    await page.getByRole("button", { name: "Remove resume" }).click();
    // The section goes back to a plain upload form.
    await expect(page.getByRole("button", { name: "Upload resume" })).toBeVisible();
    expect((await page.request.get(`/api/resume/${studentId}`)).status()).toBe(404);
    const s = await upload(page, "Demo Student resume.pdf", pdf);
    await expect(s.getByText(/Resume saved/)).toBeVisible();
  });
});
