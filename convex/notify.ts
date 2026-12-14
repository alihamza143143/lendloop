import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { recordEventOnce } from "./lib/automation";
import { signRequest } from "./lib/hmac";
import { loanStatus } from "./lib/validators";

// Convex -> n8n: "a borrow request was created or changed status".
//
// A mutation schedules sendLoanEvent (see lib/loanTransitions.ts). This action
// builds a minimal payload, signs it, and POSTs it to the n8n webhook. Network
// errors, timeouts, 429 and 5xx are retried with backoff by rescheduling this
// same action. The final outcome, sent or failed, is stored as an
// automationEvent so the UI shows it and nothing fails silently.

const recipient = v.union(v.literal("lender"), v.literal("borrower"));

const MAX_ATTEMPTS = 4;
/** Wait before attempt 2, 3 and 4. */
const BACKOFF_MS = [5_000, 30_000, 120_000];
const TIMEOUT_MS = 10_000;

/**
 * Only the fields the notification needs: who to tell (opaque id and first
 * name), what happened, which tool, which dates. No emails, no Clerk ids, no
 * descriptions or anything about the other person beyond a first name.
 */
export const payloadFor = internalQuery({
  args: { loanId: v.id("loans"), status: loanStatus, recipient },
  handler: async (ctx, args) => {
    const loan = await ctx.db.get(args.loanId);
    if (!loan) return null;
    const tool = await ctx.db.get(loan.toolId);
    const toId = args.recipient === "lender" ? loan.lenderId : loan.borrowerId;
    const otherId = args.recipient === "lender" ? loan.borrowerId : loan.lenderId;
    const [to, other] = await Promise.all([ctx.db.get(toId), ctx.db.get(otherId)]);
    return {
      eventId: `${loan._id}:${args.status}`,
      type: `loan.${args.status}`,
      occurredAt: new Date().toISOString(),
      loan: {
        id: loan._id,
        status: args.status,
        startDate: loan.startDate,
        endDate: loan.endDate,
      },
      tool: { name: tool?.name ?? "a tool" },
      recipient: {
        userId: toId,
        firstName: to?.firstName ?? "Neighbor",
        role: args.recipient,
      },
      counterpart: { firstName: other?.firstName ?? "A neighbor" },
    };
  },
});

export const recordOutcome = internalMutation({
  args: {
    loanId: v.id("loans"),
    eventId: v.string(),
    status: v.union(v.literal("sent"), v.literal("failed")),
    detail: v.string(),
  },
  handler: async (ctx, args) => {
    await recordEventOnce(ctx, {
      loanId: args.loanId,
      kind: "notification",
      status: args.status,
      detail: args.detail,
      idempotencyKey: `notify:${args.eventId}`,
    });
  },
});

function isRetryable(status: number) {
  return status === 429 || status >= 500;
}

export const sendLoanEvent = internalAction({
  args: {
    loanId: v.id("loans"),
    status: loanStatus,
    recipient,
    attempt: v.number(),
  },
  // Explicit return type: this handler calls internal.notify.*, and without it
  // TypeScript's inference of the generated api type would loop on itself.
  handler: async (ctx, args): Promise<void> => {
    const eventId = `${args.loanId}:${args.status}`;
    const fail = (detail: string) =>
      ctx.runMutation(internal.notify.recordOutcome, {
        loanId: args.loanId,
        eventId,
        status: "failed",
        detail,
      });

    const url = process.env.N8N_LOAN_EVENT_WEBHOOK_URL;
    const secret = process.env.LENDLOOP_HMAC_SECRET;
    if (!url || !secret) {
      console.error("notify: N8N_LOAN_EVENT_WEBHOOK_URL or LENDLOOP_HMAC_SECRET not set");
      await fail("Notification not sent: automation is not configured.");
      return;
    }

    const payload = await ctx.runQuery(internal.notify.payloadFor, {
      loanId: args.loanId,
      status: args.status,
      recipient: args.recipient,
    });
    if (!payload) return; // Loan was deleted; nothing to tell anyone.

    const body = JSON.stringify(payload);
    let problem: string;
    let retryable: boolean;
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-LendLoop-Event-Id": eventId,
          ...(await signRequest(secret, "loan-event", body)),
        },
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.ok) {
        await ctx.runMutation(internal.notify.recordOutcome, {
          loanId: args.loanId,
          eventId,
          status: "sent",
          detail: `Notification sent to ${args.recipient}`,
        });
        return;
      }
      problem = `n8n answered ${response.status}`;
      retryable = isRetryable(response.status);
    } catch (error) {
      problem = error instanceof Error && error.name === "TimeoutError"
        ? "n8n did not answer in time"
        : "could not reach n8n";
      retryable = true;
    }

    if (retryable && args.attempt < MAX_ATTEMPTS) {
      console.warn(`notify: ${eventId} attempt ${args.attempt} failed (${problem}), retrying`);
      await ctx.scheduler.runAfter(BACKOFF_MS[args.attempt - 1], internal.notify.sendLoanEvent, {
        ...args,
        attempt: args.attempt + 1,
      });
      return;
    }
    console.error(`notify: ${eventId} failed after ${args.attempt} attempt(s): ${problem}`);
    await fail(`Notification failed: ${problem} (${args.attempt} attempt${args.attempt > 1 ? "s" : ""})`);
  },
});
