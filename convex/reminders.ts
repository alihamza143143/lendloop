import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { recordEventOnce } from "./lib/automation";
import { daysBetween, isValidDate } from "./lib/dates";

// n8n -> Convex, for the daily overdue-reminder workflow. These are internal
// functions; the only way in from outside is the signed HTTP endpoints in
// http.ts.

/** Idempotency key: at most one "sent" reminder per loan per day. */
const reminderKey = (loanId: string, date: string) => `reminder:${loanId}:${date}`;
const failedKey = (loanId: string, date: string) => `reminder-failed:${loanId}:${date}`;

/**
 * Loans that are out past their end date and haven't had a reminder sent
 * today. Because already-reminded loans are left out, running the workflow
 * twice on the same day sends nothing the second time.
 */
export const overdueLoans = internalQuery({
  args: { today: v.string() },
  handler: async (ctx, args) => {
    const active = await ctx.db
      .query("loans")
      .withIndex("by_status", (q) => q.eq("status", "active"))
      .collect();
    const result = [];
    for (const loan of active) {
      if (loan.endDate >= args.today) continue;
      const alreadySent = await ctx.db
        .query("automationEvents")
        .withIndex("by_idempotencyKey", (q) =>
          q.eq("idempotencyKey", reminderKey(loan._id, args.today)),
        )
        .unique();
      if (alreadySent) continue;
      const [tool, borrower] = await Promise.all([
        ctx.db.get(loan.toolId),
        ctx.db.get(loan.borrowerId),
      ]);
      // Only what a reminder needs. No lender details, no emails.
      result.push({
        loanId: loan._id,
        toolName: tool?.name ?? "a tool",
        endDate: loan.endDate,
        daysOverdue: daysBetween(loan.endDate, args.today),
        borrower: {
          userId: loan.borrowerId,
          firstName: borrower?.firstName ?? "Neighbor",
        },
      });
    }
    return result;
  },
});

export type ReminderWriteResult =
  | { ok: true; duplicate: boolean }
  | { ok: false; error: string };

/** Records the result of one reminder. Same key twice = one record. */
export const recordReminder = internalMutation({
  args: {
    loanId: v.string(),
    reminderDate: v.string(),
    status: v.union(v.literal("sent"), v.literal("failed")),
    detail: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<ReminderWriteResult> => {
    const loanId = ctx.db.normalizeId("loans", args.loanId);
    if (!loanId || !(await ctx.db.get(loanId))) {
      return { ok: false, error: "unknown loan" };
    }
    if (!isValidDate(args.reminderDate)) {
      return { ok: false, error: "reminderDate must be YYYY-MM-DD" };
    }
    const { created } = await recordEventOnce(ctx, {
      loanId,
      kind: "reminder",
      status: args.status,
      detail:
        args.status === "sent"
          ? "Overdue reminder sent to borrower"
          : `Overdue reminder failed${args.detail ? `: ${args.detail}` : ""}`,
      idempotencyKey:
        args.status === "sent"
          ? reminderKey(loanId, args.reminderDate)
          : failedKey(loanId, args.reminderDate),
    });
    return { ok: true, duplicate: !created };
  },
});
