"use client";

import type { FunctionReturnType } from "convex/server";
import type { ReactNode } from "react";
import type { api } from "@/convex/_generated/api";
import { formatRange } from "./labels";
import { ActivityLine, Empty, Loading, StatusPill, TrustedBadge } from "./ui";

export type LoanRow = NonNullable<FunctionReturnType<typeof api.loans.myRequests>>[number];

/** Shared list for "My requests" and "Incoming". Actions differ per side. */
export function LoanList({
  loans,
  otherLabel,
  showTrusted = false,
  empty,
  actions,
}: {
  loans: LoanRow[] | null | undefined;
  otherLabel: string;
  /** Show the other person's Trusted Lender badge (when they are the lender). */
  showTrusted?: boolean;
  empty: ReactNode;
  actions: (loan: LoanRow) => ReactNode;
}) {
  if (loans === undefined || loans === null) return <Loading />;
  if (loans.length === 0) return <Empty>{empty}</Empty>;
  return (
    <ul className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {loans.map((loan) => (
        <li
          key={loan.id}
          data-testid="loan"
          className={`rounded-2xl bg-paper p-5 ring-1 ${loan.overdue ? "ring-2 ring-stop" : "ring-ink/10"}`}
        >
          <div className="flex items-start justify-between gap-3">
            <h2 className="min-w-0 text-lg font-bold">
              {loan.toolName}
              {loan.toolRemoved && <span className="ml-2 text-sm font-normal text-ink-soft">(removed)</span>}
            </h2>
            <StatusPill status={loan.status} overdue={loan.overdue} />
          </div>
          <p className="mt-1 text-[15px]">{formatRange(loan.startDate, loan.endDate)}</p>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-ink-soft">
            {otherLabel} {loan.otherFirstName}
            {showTrusted && loan.otherTrustedLender && <TrustedBadge />}
          </p>
          <div className="mt-4 flex flex-wrap items-start gap-2 empty:hidden">{actions(loan)}</div>
          <ActivityLine activity={loan.activity} />
        </li>
      ))}
    </ul>
  );
}
