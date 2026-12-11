import { defineConfig, devices } from "@playwright/test";

/**
 * Journey tests: one file per kind of user, signing in with the test accounts
 * in demo-logins.local.json (git-ignored). Runs against the local app by
 * default; set BASE_URL to test the live site.
 *
 *   npm run e2e                        # local (starts nothing: run `npm run dev` first)
 *   BASE_URL=https://mera-safar-nine.vercel.app npm run e2e
 */
export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 2,
  retries: 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: process.env.BASE_URL ?? "http://localhost:3000",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] }, testIgnore: /phone\.spec\.ts/ },
    { name: "phone", use: { ...devices["Pixel 7"] }, testMatch: /phone\.spec\.ts/ },
  ],
});
