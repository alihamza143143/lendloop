"use client";

import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { LoanList } from "@/components/LoanList";
import { ActionButton, PageTitle } from "@/components/ui";

export default function IncomingPage() {
  const loans = useQuery(api.loans.incoming);
  const approve = useMutation(api.loans.approve);
  const decline = useMutation(api.loans.decline);
  const handOver = useMutation(api.loans.markHandedOver);
  const markReturned = useMutation(api.loans.markReturned);

  return (
    <>
      <PageTitle title="Incoming requests" />
      <LoanList
        loans={loans}
        otherLabel="Requested by"
        empty="No one has asked to borrow your tools yet."
        actions={(loan) => {
          const loanId = loan.id;
          switch (loan.status) {
            case "requested":
              return (
                <>
                  <ActionButton variant="primary" run={() => approve({ loanId })}>
                    Approve
                  </ActionButton>
                  <ActionButton variant="danger" run={() => decline({ loanId })}>
                    Decline
                  </ActionButton>
                </>
              );
            case "approved":
              return (
                <ActionButton variant="primary" run={() => handOver({ loanId })}>
                  Mark handed over
                </ActionButton>
              );
            case "active":
              return (
                <ActionButton variant="primary" run={() => markReturned({ loanId })}>
                  Mark returned
                </ActionButton>
              );
            default:
              return null;
          }
        }}
      />
    </>
  );
}
