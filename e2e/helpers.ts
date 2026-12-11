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
export async function signIn(page: Page, who: Who) {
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
  return (await nav.getByRole("link").allInnerTexts()).map((t) => t.trim()).filter(Boolean);
}

/** Open a menu item by its label. */
export async function go(page: Page, label: string) {
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: label, exact: true }).click();
}

export const stamp = () => `E2E ${new Date().toISOString().slice(11, 19)}-${Math.random().toString(36).slice(2, 6)}`;
