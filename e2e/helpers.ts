import { expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

type Login = { email: string; password: string; label: string };
let cache: Record<string, Login> | null = null;

/** Test-account passwords live only in the git-ignored demo-logins.local.json. */
function logins(): Record<string, Login> {
  if (!cache) {
    try {
      cache = JSON.parse(readFileSync(join(process.cwd(), "demo-logins.local.json"), "utf8"));
    } catch {
      throw new Error("demo-logins.local.json is missing. It holds the test-account passwords and is never committed.");
    }
  }
  return cache!;
}

export type Who = "founder" | "ops" | "teacher.tqc" | "teacher.panaah" | "partner.panaah" | "partner.viewer"
  | "partner.college" | "placement" | "student" | "alumni";

/** Sign in through the login page's "Test accounts" box, as a real person would. */
/**
 * Tests see every folded section open, unless a test closes one itself or calls
 * `keepFolds(page)` first to check how a page looks to a new visitor.
 */
async function openAllFolds(page: Page) {
  await page.addInitScript(() => {
    const get = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      const v = get.call(this, key);
      if (this !== window.localStorage || !key.startsWith("fold-test:") || v !== null) return v;
      return get.call(window.sessionStorage, "e2e:keep-folds") === "1" ? null : "1";
    };
  });
}

/** From now on in this tab, show folded sections as a first-time visitor would. */
export async function keepFolds(page: Page) {
  await page.evaluate(() => window.sessionStorage.setItem("e2e:keep-folds", "1"));
}

export async function signIn(page: Page, who: Who) {
  await openAllFolds(page);
  const l = logins()[who];
  await page.goto("/login");
  await page.getByText("Test accounts (prototype)").click();
  await page.getByLabel("Test account email").fill(l.email);
  await page.getByLabel("Password").fill(l.password);
  await page.getByRole("button", { name: "Sign in to the test account" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}

/** The links in the main menu, in order. */
export async function menu(page: Page): Promise<string[]> {
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav).toBeAttached();
  // textContent, so links inside a folded group count too.
  return (await nav.getByRole("link", { includeHidden: true }).allTextContents()).map((t) => t.trim()).filter(Boolean);
}

/** Open a menu item by its label. */
/** Menu labels renamed when the menu was grouped (12 Dec); older tests still use the short names. */
const RENAMED: Record<string, string> = {
  Partners: "All partners",
  Batches: "All batches",
  Placement: "Ready students",
  "My batches": "Dashboard",
};

export async function go(page: Page, label: string) {
  const nav = page.getByRole("navigation", { name: "Main" });
  const name = RENAMED[label] ?? label;
  const link = nav.getByRole("link", { name, exact: true, includeHidden: true });
  await link.waitFor({ state: "attached" });
  // Links in a folded group (Setup) need the group opened first.
  const folded = nav.locator("details:not([open])").filter({ has: page.getByRole("link", { name, exact: true, includeHidden: true }) });
  if (await folded.count()) await folded.locator("summary").click();
  await link.click();
}

export const stamp = () => `E2E ${new Date().toISOString().slice(11, 19)}-${Math.random().toString(36).slice(2, 6)}`;

/** Opens every folded section (accordion) on the page, so tests can read what's inside. */
export async function openFolds(page: Page) {
  const closed = page.locator('main:visible button.fold-toggle[aria-expanded="false"]');
  // Wait for the page with the sections to be there (a menu click may still be loading).
  await page.locator("main:visible button.fold-toggle").first().waitFor();
  // Retries until every section is open: a click before the page has finished
  // loading does nothing, so click again until it takes.
  await expect(async () => {
    const n = await closed.count();
    for (let i = 0; i < n; i++) await closed.first().click({ timeout: 2000 }).catch(() => {});
    expect(await closed.count()).toBe(0);
  }).toPass({ timeout: 15000 });
}
