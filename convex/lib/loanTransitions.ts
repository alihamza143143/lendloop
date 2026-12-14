import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import type { LoanStatus } from "./validators";

export type Recipient = "lender" | "borrower";

/**
 * Schedules the n8n notification for a loan's new status. Scheduling inside
 * the mutation is atomic: if the mutation commits, the notification will be
 * attempted; if it rolls back, nothing is sent. The send itself runs later in
 * an action, so a slow or broken n8n never blocks the user's click.
 */
export async function queueNotification(
  ctx: MutationCtx,
  loan: Doc<"loans">,
  status: LoanStatus,
  recipient: Recipient,
) {
  await ctx.scheduler.runAfter(0, internal.notify.sendLoanEvent, {
    loanId: loan._id,
    status,
    recipient,
    attempt: 1,
  });
}

/** Changes a loan's status and queues the matching notification. */
export async function transitionLoan(
  ctx: MutationCtx,
  loan: Doc<"loans">,
  status: LoanStatus,
  recipient: Recipient,
  extra: Partial<Pick<Doc<"loans">, "decidedAt" | "handedOverAt" | "returnedAt">> = {},
) {
  await ctx.db.patch(loan._id, { status, ...extra });
  await queueNotification(ctx, { ...loan, status }, status, recipient);
}

/** When a listing is removed, open requests and future bookings are cancelled. */
export async function closeOpenLoansForRemovedTool(
  ctx: MutationCtx,
  loans: Doc<"loans">[],
) {
  for (const loan of loans) {
    if (loan.status === "requested" || loan.status === "approved") {
      await transitionLoan(ctx, loan, "cancelled", "borrower", {
        decidedAt: Date.now(),
      });
    }
  }
}
