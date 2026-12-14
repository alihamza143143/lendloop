import { clerk } from "@clerk/testing/playwright";
import { expect, test } from "@playwright/test";

// Every page at every width we support: no horizontal scroll, and every
// visible button and link in our UI is at least 44px tall (tap target).
const WIDTHS = [360, 390, 414, 768, 1024, 1280, 1440];
const PAGES = ["/board", "/listings", "/requests", "/incoming", "/admin"];

test.describe.configure({ timeout: 10 * 60_000 });

test("no horizontal scroll and 44px tap targets at every width", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-1280", "sets its own widths; run once");
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/");
  await clerk.signIn({ page, emailAddress: process.env.E2E_ADMIN_EMAIL! }); // admin sees every page

  const problems: string[] = [];
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 800 });
    for (const path of ["/", ...PAGES]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 45_000 });
      await page.waitForTimeout(800);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (overflow > 0) problems.push(`${width}px ${path}: ${overflow}px horizontal scroll`);

      // Our own controls only (Clerk's avatar sits in a 44px wrapper of ours).
      const small = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>("main button, main a, nav a, main select, main input")]
          .filter((el) => el.offsetParent !== null && !el.closest("[class*='cl-']"))
          .map((el) => ({ text: (el.textContent || el.getAttribute("aria-label") || el.tagName).trim().slice(0, 30), h: el.getBoundingClientRect().height }))
          .filter((c) => c.h > 0 && c.h < 44),
      );
      for (const c of small) problems.push(`${width}px ${path}: "${c.text}" is ${Math.round(c.h)}px tall`);
    }
  }
  console.log(problems.length ? problems.join("\n") : `checked ${WIDTHS.length} widths x ${PAGES.length + 1} pages: no problems`);
  expect(problems).toEqual([]);
  await context.close();
});
