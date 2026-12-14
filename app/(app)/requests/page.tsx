"use client";

import { useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { api } from "@/convex/_generated/api";
import { LoanList } from "@/components/LoanList";
import { ActionButton, PageTitle } from "@/components/ui";

export default function MyRequestsPage() {
  const loans = useQuery(api.loans.myRequests);
  const cancel = useMutation(api.loans.cancel);

  return (
    <>
      <PageTitle title="My requests" />
      <LoanList
        loans={loans}
        otherLabel="From"
        showTrusted
        empty={
          <>
            You haven&apos;t asked to borrow anything yet.{" "}
            <Link href="/board" className="inline-flex min-h-11 items-center font-semibold text-ink underline underline-offset-4">
              Browse the board
            </Link>
          </>
        }
        actions={(loan) =>
          (loan.status === "requested" || loan.status === "approved") && (
            <ActionButton
              variant="danger"
              confirm={`Cancel your request for "${loan.toolName}"?`}
              run={() => cancel({ loanId: loan.id })}
            >
              Cancel request
            </ActionButton>
          )
        }
      />
    </>
  );
}
