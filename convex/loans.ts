import { v } from "convex/values";
import { mutation, query, type QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import {
  getCurrentUser,
  requireBorrower,
  requireLender,
  requireUser,
} from "./lib/auth";
import { recentEvents } from "./lib/automation";
import {
  addDays,
  daysBetween,
  isValidDate,
  rangesOverlap,
  todayUtc,
} from "./lib/dates";
import { fail } from "./lib/errors";
import { isBlocking } from "./lib/loanState";
import { queueNotification, transitionLoan } from "./lib/loanTransitions";
import { canRequestTool } from "./lib/permissions";
import { LIMITS } from "./lib/validators";

/** Validates a requested date range. Throws INVALID_INPUT with a clear message. */
function validateRange(startDate: string, endDate: string, today: string) {
  if (!isValidDate(startDate) || !isValidDate(endDate)) {
    fail("INVALID_INPUT", "Dates must look like 2026-12-31.");
  }
  // One day of grace so a neighbour ahead of UTC can still pick "today".
  if (startDate < addDays(today, -1)) {
    fail("INVALID_INPUT", "The start date is in the past.");
  }
  if (startDate > addDays(today, LIMITS.maxDaysAhead)) {
    fail("INVALID_INPUT", `You can book up to ${LIMITS.maxDaysAhead} days ahead.`);
  }
  if (endDate < startDate) {
    fail("INVALID_INPUT", "The end date must be on or after the start date.");
  }
  if (daysBetween(startDate, endDate) + 1 > LIMITS.maxLoanDays) {
    fail("INVALID_INPUT", `A loan can be at most ${LIMITS.maxLoanDays} days.`);
  }
}

async function loansForTool(ctx: QueryCtx, toolId: Doc<"tools">["_id"]) {
  return await ctx.db
    .query("loans")
    .withIndex("by_tool", (q) => q.eq("toolId", toolId))
    .collect();
}

/** Throws if the range clashes with a confirmed or active loan on the tool. */
function assertNoClash(
  loans: Doc<"loans">[],
  range: { startDate: string; endDate: string },
  ignoreLoanId?: Doc<"loans">["_id"],
) {
  const clash = loans.find(
    (l) => l._id !== ignoreLoanId && isBlocking(l) && rangesOverlap(l, range),
  );
  if (clash) {
    fail(
      "CONFLICT",
      `Already booked from ${clash.startDate} to ${clash.endDate}. Pick other dates.`,
    );
  }
}

export const request = mutation({
  args: {
    toolId: v.id("tools"),
    startDate: v.string(),
    endDate: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (!tool || tool.removedAt !== undefined) {
      fail("NOT_FOUND", "That tool is no longer listed.");
    }
    if (!canRequestTool(user, tool)) {
      fail("FORBIDDEN", "You can't borrow your own tool.");
    }
    validateRange(args.startDate, args.endDate, todayUtc());

    const loans = await loansForTool(ctx, tool._id);
    assertNoClash(loans, args);
    const duplicate = loans.find(
      (l) => l.borrowerId === user._id && l.status === "requested" && rangesOverlap(l, args),
    );
    if (duplicate) fail("CONFLICT", "You already asked for these dates.");

    const loanId = await ctx.db.insert("loans", {
      toolId: tool._id,
      borrowerId: user._id,
      lenderId: tool.ownerId,
      startDate: args.startDate,
      endDate: args.endDate,
      status: "requested",
      createdAt: Date.now(),
    });
    await queueNotification(ctx, (await ctx.db.get(loanId))!, "requested", "lender");
    return loanId;
  },
});

export const approve = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, args) => {
    const { loan } = await requireLender(ctx, args.loanId);
    if (loan.status !== "requested") fail("CONFLICT", "This request was already answered.");
    if (loan.endDate < todayUtc()) fail("CONFLICT", "These dates have already passed.");
    // Checked again here: another request may have been approved meanwhile.
    assertNoClash(await loansForTool(ctx, loan.toolId), loan, loan._id);
    await transitionLoan(ctx, loan, "approved", "borrower", { decidedAt: Date.now() });
  },
});

export const decline = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, args) => {
    const { loan } = await requireLender(ctx, args.loanId);
    if (loan.status !== "requested") fail("CONFLICT", "This request was already answered.");
    await transitionLoan(ctx, loan, "declined", "borrower", { decidedAt: Date.now() });
  },
});

export const cancel = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, args) => {
    const { loan } = await requireBorrower(ctx, args.loanId);
    if (loan.status !== "requested" && loan.status !== "approved") {
      fail("CONFLICT", "Only open requests can be cancelled.");
    }
    await transitionLoan(ctx, loan, "cancelled", "lender", { decidedAt: Date.now() });
  },
});

/** Lender confirms the borrower picked the tool up. The loan is now "out". */
export const markHandedOver = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, args) => {
    const { loan } = await requireLender(ctx, args.loanId);
    if (loan.status !== "approved") fail("CONFLICT", "Only approved loans can be handed over.");
    await transitionLoan(ctx, loan, "active", "borrower", { handedOverAt: Date.now() });
  },
});

/** Lender confirms the tool came back. */
export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, args) => {
    const { loan } = await requireLender(ctx, args.loanId);
    if (loan.status !== "active") fail("CONFLICT", "Only loans that are out can be returned.");
    await transitionLoan(ctx, loan, "returned", "borrower", { returnedAt: Date.now() });
  },
});

/** Shapes a loan for the UI: the tool, the other person's first name, activity. */
async function present(ctx: QueryCtx, loan: Doc<"loans">, otherId: Doc<"users">["_id"]) {
  const tool = await ctx.db.get(loan.toolId);
  const other = await ctx.db.get(otherId);
  return {
    id: loan._id,
    toolName: tool?.name ?? "Removed tool",
    toolRemoved: tool?.removedAt !== undefined,
    otherFirstName: other?.firstName ?? "Neighbor",
    otherTrustedLender: other?.trustedLender ?? false,
    startDate: loan.startDate,
    endDate: loan.endDate,
    status: loan.status,
    overdue: loan.status === "active" && loan.endDate < todayUtc(),
    createdAt: loan.createdAt,
    activity: await recentEvents(ctx, loan._id),
  };
}

/** Loans where I am the borrower ("My requests"). */
export const myRequests = query({
  args: {},
  handler: async (ctx) => {
    const me = await getCurrentUser(ctx);
    if (!me) return null;
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", me._id))
      .order("desc")
      .collect();
    return await Promise.all(loans.map((l) => present(ctx, l, l.lenderId)));
  },
});

/** Loans on my tools ("Incoming requests"). */
export const incoming = query({
  args: {},
  handler: async (ctx) => {
    const me = await getCurrentUser(ctx);
    if (!me) return null;
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_lender", (q) => q.eq("lenderId", me._id))
      .order("desc")
      .collect();
    return await Promise.all(loans.map((l) => present(ctx, l, l.borrowerId)));
  },
});
