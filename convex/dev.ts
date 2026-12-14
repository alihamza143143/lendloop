import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { addDays, todayUtc } from "./lib/dates";

// Local testing helper: pretend a loan that is out has run past its end date,
// so the overdue-reminder workflow has something to do.
//
// Safe to ship: it is an internal mutation (browsers can't call it; only
// `npx convex run` with the deployment's admin key can), and it refuses to run
// unless LENDLOOP_DEV_TOOLS=true is set on that deployment.
export const backdateLoan = internalMutation({
  args: { toolName: v.string(), daysOverdue: v.number() },
  handler: async (ctx, args) => {
    if (process.env.LENDLOOP_DEV_TOOLS !== "true") {
      throw new Error("Dev tools are off on this deployment (LENDLOOP_DEV_TOOLS).");
    }
    const tools = await ctx.db.query("tools").collect();
    const tool = tools.find((t) => t.name === args.toolName && t.removedAt === undefined);
    if (!tool) throw new Error(`No listed tool named "${args.toolName}"`);
    const loan = (
      await ctx.db
        .query("loans")
        .withIndex("by_tool", (q) => q.eq("toolId", tool._id))
        .collect()
    ).find((l) => l.status === "active");
    if (!loan) throw new Error(`"${args.toolName}" is not out on loan`);

    const endDate = addDays(todayUtc(), -args.daysOverdue);
    await ctx.db.patch(loan._id, { startDate: addDays(endDate, -2), endDate });
    return { loanId: loan._id, endDate };
  },
});

// Local testing helper: delete all tools, loans and automation events (users
// and their roles stay), so an end-to-end run starts from an empty board.
// Same guard as above: internal, and only with LENDLOOP_DEV_TOOLS=true.
export const resetData = internalMutation({
  args: {},
  handler: async (ctx) => {
    if (process.env.LENDLOOP_DEV_TOOLS !== "true") {
      throw new Error("Dev tools are off on this deployment (LENDLOOP_DEV_TOOLS).");
    }
    let deleted = 0;
    for (const table of ["automationEvents", "loans", "tools"] as const) {
      for (const row of await ctx.db.query(table).collect()) {
        await ctx.db.delete(row._id);
        deleted++;
      }
    }
    return { deleted };
  },
});
