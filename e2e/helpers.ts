import { clerk } from "@clerk/testing/playwright";
import { expect, type Browser, type Page, type TestInfo } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export const N8N_URL = "http://localhost:5678";
export const N8N_LOG = process.env.N8N_LOG_FILE ?? path.join("n8n-data", "n8n.log");
export const SHOTS = path.join("docs", "screenshots");

export type Watched = { page: Page; problems: string[]; name: string };

/** A fresh browser context (own cookies) at the project's viewport, with console and network watched. */
export async function openAs(browser: Browser, testInfo: TestInfo, name: string): Promise<Watched> {
  const { viewport, isMobile, hasTouch, deviceScaleFactor } = testInfo.project.use;
  const context = await browser.newContext({ viewport, isMobile, hasTouch, deviceScaleFactor });
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") problems.push(`[${name}] console: ${msg.text()}`);
  });
  page.on("pageerror", (err) => problems.push(`[${name}] page error: ${err.message}`));
  page.on("response", (res) => {
    if (res.status() >= 500) problems.push(`[${name}] HTTP ${res.status()} ${res.url()}`);
  });
  page.on("requestfailed", (req) => {
    const failure = req.failure()?.errorText ?? "";
    // Navigations cancel in-flight requests; that's not a failure.
    if (!failure.includes("ERR_ABORTED")) problems.push(`[${name}] request failed: ${req.url()} ${failure}`);
  });
  return { page, problems, name };
}

/** Signs in with a Clerk sign-in ticket (fast path for the second and third user). */
export async function signInWithTicket(page: Page, email: string) {
  await page.goto("/");
  await clerk.signIn({ page, emailAddress: email });
  await page.goto("/board");
  await expect(page.getByRole("heading", { name: "Tools on the board" })).toBeVisible({ timeout: 45_000 });
}

/** Signs in the way a person does: the button on the public page and Clerk's form. */
export async function signInThroughUi(page: Page, email: string, password: string) {
  await page.goto("/");
  await clerk.loaded({ page });
  await page.getByRole("button", { name: "Sign in to lend or borrow" }).click();
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  // Clerk may ask for a new-device code; +clerk_test addresses accept 424242.
  const code = page.getByRole("textbox", { name: "Enter verification code" });
  await expect(page.getByRole("heading", { name: "Tools on the board" }).or(code)).toBeVisible({ timeout: 30_000 });
  if (await code.isVisible()) {
    // Only type the code once Clerk has sent one (the Resend button shows a
    // countdown). Typing it earlier makes Clerk answer 400.
    const sent = page.getByRole("button", { name: /Resend \(\d+\)/ });
    const resend = page.getByRole("button", { name: /Didn't receive a code\? Resend$/ });
    if (!(await sent.waitFor({ timeout: 5_000 }).then(() => true, () => false))) {
      await resend.click();
      await sent.waitFor({ timeout: 15_000 });
    }
    await code.fill("424242");
  }
  // Clerk's development instance can be slow; give the redirect room.
  await expect(page).toHaveURL(/\/board/, { timeout: 60_000 });
  await expect(page.getByRole("heading", { name: "Tools on the board" })).toBeVisible({ timeout: 45_000 });
}

/**
 * Saves a screenshot and checks the page has no horizontal scroll. Phones get
 * a viewport shot (what the person sees, with the tab bar where it really is);
 * desktop gets the full page.
 */
export async function shot(page: Page, testInfo: TestInfo, name: string) {
  fs.mkdirSync(SHOTS, { recursive: true });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `horizontal scroll on ${name}`).toBeLessThanOrEqual(0);
  const isPhone = (page.viewportSize()?.width ?? 1280) < 768;
  await page.screenshot({ path: path.join(SHOTS, `${testInfo.project.name}-${name}.png`), fullPage: !isPhone });
}

/** Goes to a page through the app's own navigation (bottom bar on phones, header tabs on desktop). */
export async function nav(page: Page, label: "Board" | "My listings" | "My requests" | "Incoming" | "Admin") {
  const short: Record<string, string> = { "My listings": "Listings", "My requests": "Requests" };
  const isPhone = (page.viewportSize()?.width ?? 1280) < 768;
  const name = isPhone ? (short[label] ?? label) : label;
  await page.getByRole("navigation", { name: "Main" }).filter({ visible: true }).getByRole("link", { name: new RegExp(`^${name}`) }).first().click();
}

/** Runs an internal Convex function with the deployment's admin key (CLI). */
// Calls the Convex CLI through node directly (no shell), so JSON arguments keep their quotes.
const CONVEX_CLI = path.join("node_modules", "convex", "bin", "main.js");

export function convexRun(fn: string, args: object) {
  return execFileSync(process.execPath, [CONVEX_CLI, "run", fn, JSON.stringify(args)], { encoding: "utf8" });
}

export function convexEnvSet(name: string, value: string) {
  execFileSync(process.execPath, [CONVEX_CLI, "env", "set", name, value], { stdio: "ignore" });
}

export function n8nLog(): string {
  return fs.existsSync(N8N_LOG) ? fs.readFileSync(N8N_LOG, "utf8") : "";
}

export function countMatches(text: string, needle: string) {
  return text.split(needle).length - 1;
}

/** Waits until the n8n log contains `needle` at least `times` times. */
export async function waitForN8nLog(needle: string, times = 1) {
  await expect.poll(() => countMatches(n8nLog(), needle), { timeout: 60_000 }).toBeGreaterThanOrEqual(times);
}

/**
 * Opens the daily overdue workflow in the n8n editor and runs it by hand,
 * the same way you would when testing it. Logs in with the owner account from
 * .env.local (E2E_N8N_EMAIL / E2E_N8N_PASSWORD). Returns what the run's Code
 * nodes logged (manual runs log to the editor's browser console) and saves a
 * screenshot of the executed canvas.
 */
export async function runOverdueWorkflowInN8n(browser: Browser, screenshotPath?: string): Promise<string> {
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await context.newPage();
  const logged: string[] = [];
  page.on("console", (msg) => logged.push(msg.text()));
  await page.goto(`${N8N_URL}/workflow/lendloopOverdue1`);
  const email = page.locator('input[name="emailOrLdapLoginId"]');
  const execute = page.locator('[data-test-id="execute-workflow-button"]');
  // The editor redirects to sign-in after it loads, so wait for whichever appears.
  await expect(email.or(execute)).toBeVisible({ timeout: 30_000 });
  if (await email.isVisible()) {
    await email.fill(process.env.E2E_N8N_EMAIL!);
    await page.locator('input[name="password"]').fill(process.env.E2E_N8N_PASSWORD!);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(execute).toBeVisible({ timeout: 30_000 });
  }
  await execute.click();
  // When a manual run ends the editor offers "Clear execution" and the button is idle again.
  await expect(page.getByText("Clear execution")).toBeVisible({ timeout: 60_000 });
  await expect(execute).toBeEnabled({ timeout: 60_000 });
  await page.waitForTimeout(2_000);
  if (screenshotPath) await page.screenshot({ path: screenshotPath });
  await context.close();
  return logged.join("\n");
}
