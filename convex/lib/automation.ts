import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { AutomationKind, AutomationStatus } from "./validators";

/**
 * Inserts an automation event once per idempotencyKey.
 *
 * Convex has no unique constraints, but a mutation is a serialisable
 * transaction: if two retries race, one commits and the other is re-run,
 * sees the existing row, and returns it. So the same key twice always means
 * one record.
 */
export async function recordEventOnce(
  ctx: MutationCtx,
  event: {
    loanId: Id<"loans">;
    kind: AutomationKind;
    status: AutomationStatus;
    detail: string;
    idempotencyKey: string;
  },
): Promise<{ created: boolean; event: Doc<"automationEvents"> }> {
  const existing = await ctx.db
    .query("automationEvents")
    .withIndex("by_idempotencyKey", (q) =>
      q.eq("idempotencyKey", event.idempotencyKey),
    )
    .unique();
  if (existing) return { created: false, event: existing };

  const id = await ctx.db.insert("automationEvents", {
    ...event,
    detail: event.detail.slice(0, 200),
    createdAt: Date.now(),
  });
  return { created: true, event: (await ctx.db.get(id))! };
}

/** Newest few automation events for a loan, for the activity line in the UI. */
export async function recentEvents(
  ctx: QueryCtx,
  loanId: Id<"loans">,
  limit = 3,
) {
  const events = await ctx.db
    .query("automationEvents")
    .withIndex("by_loan", (q) => q.eq("loanId", loanId))
    .order("desc")
    .take(limit);
  return events.map((e) => ({
    kind: e.kind,
    status: e.status,
    detail: e.detail,
    createdAt: e.createdAt,
  }));
}
