"use client";

import { useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { api } from "@/convex/_generated/api";
import { useMe } from "@/components/AppShell";
import { formatRange } from "@/components/labels";
import { ActionButton, ActivityLine, Empty, Loading, PageTitle, StatusPill, TrustedBadge } from "@/components/ui";

function AdminView() {
  const users = useQuery(api.admin.users);
  const loans = useQuery(api.admin.allLoans);
  const setTrusted = useMutation(api.admin.setTrustedLender);

  return (
    <>
      <PageTitle title="Admin" />
      <p className="-mt-3 mb-8 max-w-2xl text-ink-soft">
        Mark trusted lenders and see every loan. To remove a listing, use Remove listing on the{" "}
        <Link href="/board" className="inline-flex min-h-11 items-center font-semibold text-ink underline underline-offset-4">
          board
        </Link>
        .
      </p>

      <section aria-labelledby="members-heading" className="mb-10">
        <h2 id="members-heading" className="type-wide mb-3 text-xl font-extrabold">
          Members
        </h2>
        {users === undefined ? (
          <Loading />
        ) : (
          <ul className="divide-y divide-board-deep rounded-2xl bg-paper ring-1 ring-ink/10">
            {users.map((u) => (
              <li key={u.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3" data-testid="member">
                <span className="flex flex-wrap items-center gap-2 font-semibold">
                  {u.firstName}
                  {u.role === "admin" && <span className="text-sm font-normal text-ink-soft">admin</span>}
                  {u.trustedLender && <TrustedBadge />}
                </span>
                <ActionButton
                  variant={u.trustedLender ? "secondary" : "primary"}
                  run={() => setTrusted({ userId: u.id, trusted: !u.trustedLender })}
                >
                  {u.trustedLender ? "Remove Trusted Lender" : "Mark Trusted Lender"}
                </ActionButton>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="loans-heading">
        <h2 id="loans-heading" className="type-wide mb-3 text-xl font-extrabold">
          All loans
        </h2>
        {loans === undefined ? (
          <Loading />
        ) : loans.length === 0 ? (
          <Empty>No loans yet.</Empty>
        ) : (
          <ul className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {loans.map((loan) => (
              <li
                key={loan.id}
                data-testid="admin-loan"
                className={`rounded-2xl bg-paper p-5 ring-1 ${loan.overdue ? "ring-2 ring-stop" : "ring-ink/10"}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <h3 className="min-w-0 font-bold">{loan.toolName}</h3>
                  <StatusPill status={loan.status} overdue={loan.overdue} />
                </div>
                <p className="mt-1 text-[15px]">{formatRange(loan.startDate, loan.endDate)}</p>
                <p className="mt-1 text-sm text-ink-soft">
                  {loan.borrowerFirstName} borrowing from {loan.lenderFirstName}
                </p>
                <ActivityLine activity={loan.activity} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

export default function AdminPage() {
  const me = useMe();
  // The UI check only hides the page; Convex refuses these queries for non-admins anyway.
  if (me.role !== "admin") {
    return <Empty>This page is for LendLoop admins.</Empty>;
  }
  return <AdminView />;
}
