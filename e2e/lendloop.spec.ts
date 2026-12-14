import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import {
  convexEnvSet,
  convexRun,
  countMatches,
  n8nLog,
  nav,
  openAs,
  runOverdueWorkflowInN8n,
  shot,
  SHOTS,
  signInThroughUi,
  signInWithTicket,
  waitForN8nLog,
  type Watched,
} from "./helpers";

// One full pass of the product per viewport, with three real Clerk users:
// Alice lends, Bob borrows, Ada is the admin. Requires Next.js, the local
// Convex deployment and n8n to be running (see README).

const env = process.env;
const n8nSecret = readFileSync(".env.n8n", "utf8").match(/LENDLOOP_HMAC_SECRET=(.+)/)![1].trim();

test("lend, borrow, notify, remind, return, admin and a broken signature", async ({ browser }, testInfo) => {
  const tag = `${testInfo.project.name.split("-")[0]} ${Date.now().toString(36).slice(-4)}`;
  const trimmer = `Hedge trimmer ${tag}`;
  const stove = `Camping stove ${tag}`;
  const washer = `Pressure washer ${tag}`;
  const pages: Watched[] = [];
  const isPhone = testInfo.project.name.startsWith("mobile");

  // --- Public page, signed out --------------------------------------------
  const visitor = await openAs(browser, testInfo, "visitor");
  pages.push(visitor);
  await visitor.page.goto("/");
  await expect(visitor.page.getByRole("heading", { name: "LendLoop" })).toBeVisible();
  await expect(visitor.page.getByText("Borrow what you need. Lend what you don't.")).toBeVisible();
  await expect(visitor.page.getByRole("button", { name: "Sign in to lend or borrow" })).toBeVisible();
  await shot(visitor.page, testInfo, "01-public");

  // --- Alice signs in through the real button and lists three tools ---------
  const alice = await openAs(browser, testInfo, "alice");
  pages.push(alice);
  await signInThroughUi(alice.page, env.E2E_ALICE_EMAIL!, env.E2E_PASSWORD!);
  await nav(alice.page, "My listings");
  for (const [name, category, description] of [
    [trimmer, "Garden", "Cordless, 50cm blade, battery charged."],
    [stove, "Camping", "Two burners, gas not included."],
    [washer, "Cleaning", "Good for patios and bikes."],
  ]) {
    await alice.page.getByRole("button", { name: "List a tool" }).click();
    await alice.page.getByLabel("Tool name").fill(name);
    await alice.page.getByLabel("Category").selectOption({ label: category });
    await alice.page.getByLabel("Condition").selectOption({ label: "Good" });
    await alice.page.getByLabel("Short description").fill(description);
    await alice.page.getByRole("button", { name: "List this tool" }).click();
    await expect(alice.page.getByTestId("my-tool").filter({ hasText: name })).toBeVisible();
  }
  await shot(alice.page, testInfo, "02-my-listings");

  // --- Public list: name and category only, no owner details ---------------
  const wsFrames: string[] = [];
  const convexHost = new URL(env.NEXT_PUBLIC_CONVEX_URL!).host;
  visitor.page.on("websocket", (ws) => {
    if (ws.url().includes(convexHost)) ws.on("framereceived", (f) => wsFrames.push(String(f.payload)));
  });
  await visitor.page.reload();
  const publicList = visitor.page.getByTestId("public-tools");
  await expect(publicList.getByText(trimmer)).toBeVisible();
  await expect(visitor.page.getByRole("button", { name: "Sign in to lend or borrow" })).toBeVisible();
  const publicText = await visitor.page.locator("body").innerText();
  expect(publicText).not.toMatch(/Alice|Lent by|Trusted|@|Cordless, 50cm/);
  // What actually came over the wire from Convex for the public query.
  await expect.poll(() => wsFrames.join("").includes(trimmer)).toBe(true);
  const wire = wsFrames.join("");
  expect(wire).not.toMatch(/Alice|ownerId|user_|clerk|Cordless, 50cm/);
  await shot(visitor.page, testInfo, "03-public-with-tools");

  // --- Bob filters the board and asks to borrow the trimmer ----------------
  const bob = await openAs(browser, testInfo, "bob");
  pages.push(bob);
  await signInWithTicket(bob.page, env.E2E_BOB_EMAIL!);
  if (isPhone) {
    await bob.page.getByRole("combobox", { name: "Category" }).selectOption({ label: "Garden" });
  } else {
    await bob.page.getByRole("group", { name: "Filter by category" }).getByRole("button", { name: "Garden" }).click();
  }
  const card = bob.page.getByTestId("board-tool").filter({ hasText: trimmer });
  await expect(card).toBeVisible();
  await expect(bob.page.getByTestId("board-tool").filter({ hasText: stove })).toHaveCount(0); // filtered out
  await expect(card.getByText("Lent by Alice")).toBeVisible();
  await card.getByRole("button", { name: "Ask to borrow" }).click();
  await shot(bob.page, testInfo, "04-board-request-form");
  await card.getByRole("button", { name: "Send request" }).click();
  await expect(card.getByText("Your request: waiting for answer")).toBeVisible();

  await nav(bob.page, "My requests");
  const bobLoan = bob.page.getByTestId("loan").filter({ hasText: trimmer });
  await expect(bobLoan.getByText("Waiting for answer")).toBeVisible();
  // n8n received the signed webhook and logged the mock notification...
  await waitForN8nLog(`Hi Alice, Bob asked to borrow your ${trimmer}`);
  // ...and Convex recorded the outcome on the loan (the bonus activity line).
  await nav(alice.page, "Incoming");
  const aliceLoan = alice.page.getByTestId("loan").filter({ hasText: trimmer });
  await expect(aliceLoan.getByText("Notification sent to lender")).toBeVisible();
  await shot(alice.page, testInfo, "05-incoming-request");

  // --- Alice approves and hands it over ------------------------------------
  await aliceLoan.getByRole("button", { name: "Approve" }).click();
  await expect(aliceLoan.getByText("Approved", { exact: true })).toBeVisible();
  await waitForN8nLog(`Hi Bob, Alice approved your request for the ${trimmer}`);
  await aliceLoan.getByRole("button", { name: "Mark handed over" }).click();
  await expect(aliceLoan.getByText("Out on loan")).toBeVisible();
  await waitForN8nLog(`Hi Bob, Enjoy the ${trimmer}`);

  // --- Force it overdue, then run the daily workflow twice -----------------
  convexRun("dev:backdateLoan", { toolName: trimmer, daysOverdue: 2 });
  await expect(bobLoan.getByText("Overdue")).toBeVisible();
  await expect(aliceLoan.getByText("Overdue")).toBeVisible();

  const reminderLine = `the ${trimmer} was due back`;
  const firstRun = await runOverdueWorkflowInN8n(browser, `${SHOTS}/${testInfo.project.name}-06a-n8n-first-run.png`);
  await expect(bobLoan.getByText("Overdue reminder sent to borrower")).toBeVisible();
  expect(countMatches(firstRun + n8nLog(), reminderLine)).toBe(1);
  await shot(bob.page, testInfo, "06-overdue-reminder-sent");

  // Same day, second run: Convex returns no loans for it, so nothing is sent or written.
  const secondRun = await runOverdueWorkflowInN8n(browser, `${SHOTS}/${testInfo.project.name}-06b-n8n-second-run.png`);
  await bob.page.waitForTimeout(3000);
  expect(countMatches(secondRun, reminderLine)).toBe(0);
  expect(countMatches(firstRun + secondRun + n8nLog(), reminderLine)).toBe(1);
  await expect(bobLoan.getByText("Overdue reminder sent to borrower")).toHaveCount(1);

  // --- Alice marks it returned ---------------------------------------------
  await aliceLoan.getByRole("button", { name: "Mark returned" }).click();
  await expect(aliceLoan.getByText("Returned", { exact: true })).toBeVisible();
  await waitForN8nLog(`Hi Bob, Alice confirmed the ${trimmer} is back`);
  await expect(bobLoan.getByText("Returned", { exact: true })).toBeVisible();
  await shot(alice.page, testInfo, "07-returned");

  // --- Admin: trusted lender, all loans, remove any listing ----------------
  const ada = await openAs(browser, testInfo, "ada");
  pages.push(ada);
  await signInWithTicket(ada.page, env.E2E_ADMIN_EMAIL!);
  await nav(ada.page, "Admin");
  const aliceRow = ada.page.getByTestId("member").filter({ hasText: "Alice" });
  const removeTrust = aliceRow.getByRole("button", { name: "Remove Trusted Lender" });
  const markTrust = aliceRow.getByRole("button", { name: "Mark Trusted Lender" });
  await expect(removeTrust.or(markTrust)).toBeVisible();
  if (await removeTrust.isVisible()) {
    await removeTrust.click(); // an earlier run left her trusted; start from untrusted
    await expect(markTrust).toBeVisible();
    await expect(aliceRow.getByText("Trusted Lender", { exact: true })).toHaveCount(0);
  }
  await markTrust.click();
  // The button flips only once Convex has stored the change.
  await expect(removeTrust).toBeVisible();
  await expect(aliceRow.getByText("Trusted Lender", { exact: true })).toBeVisible();
  await expect(ada.page.getByTestId("admin-loan").filter({ hasText: trimmer }).getByText("Returned")).toBeVisible();
  await shot(ada.page, testInfo, "08-admin");

  await bob.page.goto("/board");
  const bobCard = bob.page.getByTestId("board-tool").filter({ hasText: trimmer });
  await expect(bobCard.getByText("Trusted Lender")).toBeVisible();

  await nav(ada.page, "Board");
  const stoveCard = ada.page.getByTestId("board-tool").filter({ hasText: stove });
  ada.page.once("dialog", (d) => d.accept());
  await stoveCard.getByRole("button", { name: "Remove listing" }).click();
  await expect(stoveCard).toHaveCount(0);
  await visitor.page.reload();
  await expect(visitor.page.getByTestId("public-tools").getByText(trimmer)).toBeVisible();
  await expect(visitor.page.getByText(stove)).toHaveCount(0);

  // A regular user can't open the admin page (and Convex refuses the data).
  await bob.page.goto("/admin");
  await expect(bob.page.getByText("This page is for LendLoop admins.")).toBeVisible();

  // --- Break the signature on purpose --------------------------------------
  // Convex now signs with a different secret than n8n expects.
  convexEnvSet("LENDLOOP_HMAC_SECRET", "deliberately-wrong-secret");
  try {
    await bob.page.goto("/board");
    const washerCard = bob.page.getByTestId("board-tool").filter({ hasText: washer });
    await washerCard.getByRole("button", { name: "Ask to borrow" }).click();
    await washerCard.getByRole("button", { name: "Send request" }).click();
    await nav(bob.page, "My requests");
    const washerLoan = bob.page.getByTestId("loan").filter({ hasText: washer });
    // n8n rejected it with 401; Convex doesn't retry a 401 and shows the failure.
    await expect(washerLoan.getByText(/Notification failed: n8n answered 401/)).toBeVisible();
    // n8n marked the run failed and the error workflow raised an alert.
    await waitForN8nLog("Rejected loan event: signature mismatch");
    expect(n8nLog()).toContain("[lendloop-alert]");
    expect(n8nLog()).not.toContain(`Bob asked to borrow your ${washer}`);
    await shot(bob.page, testInfo, "09-signature-rejected");
  } finally {
    convexEnvSet("LENDLOOP_HMAC_SECRET", n8nSecret);
  }

  // And the other direction: Convex refuses an unsigned or forged n8n request.
  const site = env.NEXT_PUBLIC_CONVEX_SITE_URL!;
  const forged = await bob.page.request.get(`${site}/n8n/overdue-loans`, {
    headers: { "X-LendLoop-Timestamp": String(Math.floor(Date.now() / 1000)), "X-LendLoop-Signature": "sha256=" + "0".repeat(64) },
  });
  expect(forged.status()).toBe(401);
  const unsigned = await bob.page.request.post(`${site}/n8n/reminder-result`, {
    data: { loanId: "x", reminderDate: "2026-01-01", status: "sent" },
  });
  expect(unsigned.status()).toBe(401);

  // --- No console errors, no failed or 5xx requests ------------------------
  const problems = pages.flatMap((p) => p.problems);
  console.log(`Console and network problems: ${problems.length ? "\n" + problems.join("\n") : "none"}`);
  expect(problems).toEqual([]);
});
