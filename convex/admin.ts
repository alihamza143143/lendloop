import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireAdmin } from "./lib/auth";
import { recentEvents } from "./lib/automation";
import { todayUtc } from "./lib/dates";
import { fail } from "./lib/errors";

// Admin-only functions. Every one starts with requireAdmin, so hiding the
// admin page in the UI is a convenience, not the protection.
// (Admins remove listings through tools.remove, which allows owner or admin.)

/** Every loan, newest first. */
export const allLoans = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const loans = await ctx.db.query("loans").order("desc").take(200);
    const today = todayUtc();
    return await Promise.all(
      loans.map(async (loan) => {
        const [tool, lender, borrower] = await Promise.all([
          ctx.db.get(loan.toolId),
          ctx.db.get(loan.lenderId),
          ctx.db.get(loan.borrowerId),
        ]);
        return {
          id: loan._id,
          toolName: tool?.name ?? "Removed tool",
          lenderFirstName: lender?.firstName ?? "Neighbor",
          borrowerFirstName: borrower?.firstName ?? "Neighbor",
          startDate: loan.startDate,
          endDate: loan.endDate,
          status: loan.status,
          overdue: loan.status === "active" && loan.endDate < today,
          activity: await recentEvents(ctx, loan._id),
        };
      }),
    );
  },
});

/** Members, so an admin can mark trusted lenders. No Clerk ids or emails. */
export const users = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const users = await ctx.db.query("users").collect();
    return users.map((u) => ({
      id: u._id,
      firstName: u.firstName,
      role: u.role,
      trustedLender: u.trustedLender,
    }));
  },
});

export const setTrustedLender = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const user = await ctx.db.get(args.userId);
    if (!user) fail("NOT_FOUND", "That member no longer exists.");
    await ctx.db.patch(user._id, { trustedLender: args.trusted });
  },
});
