import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { todayUtc } from "./dates";

/** Loans that hold the tool for their dates: confirmed or currently out. */
export const BLOCKING_STATUSES = ["approved", "active"] as const;

export function isBlocking(loan: Doc<"loans">): boolean {
  return (BLOCKING_STATUSES as readonly string[]).includes(loan.status);
}

/** Whether the tool is out right now, plus its upcoming confirmed dates. */
export async function toolLoanState(ctx: QueryCtx, toolId: Id<"tools">) {
  const loans = await ctx.db
    .query("loans")
    .withIndex("by_tool", (q) => q.eq("toolId", toolId))
    .collect();
  const today = todayUtc();
  const onLoan = loans.some((l) => l.status === "active");
  const bookings = loans
    .filter((l) => isBlocking(l) && l.endDate >= today)
    .map((l) => ({ startDate: l.startDate, endDate: l.endDate }))
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
  return { onLoan, bookings, loans };
}
