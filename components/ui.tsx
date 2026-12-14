"use client";

import { useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import type { LoanStatus } from "@/convex/lib/validators";
import { errorMessage, STATUS_LABEL, timeAgo } from "./labels";

type Variant = "primary" | "secondary" | "danger" | "quiet";

const VARIANT: Record<Variant, string> = {
  primary: "bg-tool text-ink hover:bg-tool-deep",
  secondary: "bg-paper text-ink ring-1 ring-inset ring-ink/20 hover:bg-board",
  danger: "bg-paper text-stop ring-1 ring-inset ring-stop/40 hover:bg-stop-soft",
  quiet: "text-ink-soft underline underline-offset-4 hover:text-ink",
};

export function Button({
  variant = "secondary",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      {...props}
      className={`inline-flex min-h-11 items-center justify-center rounded-full px-5 text-[15px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${VARIANT[variant]} ${className}`}
    />
  );
}

/**
 * A button that runs a Convex mutation and shows its error message under it.
 * Keeps every action's loading and error handling the same.
 */
export function ActionButton({
  run,
  children,
  confirm,
  ...props
}: {
  run: () => Promise<unknown>;
  children: ReactNode;
  confirm?: string;
  variant?: Variant;
  className?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col gap-1">
      <Button
        {...props}
        disabled={busy}
        onClick={async () => {
          if (confirm && !window.confirm(confirm)) return;
          setBusy(true);
          setError(null);
          try {
            await run();
          } catch (e) {
            setError(errorMessage(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Working…" : children}
      </Button>
      {error && (
        <span role="alert" className="max-w-xs text-sm text-stop">
          {error}
        </span>
      )}
    </span>
  );
}

const STATUS_STYLE: Record<LoanStatus | "overdue" | "available" | "on_loan", string> = {
  requested: "bg-wait-soft text-wait",
  approved: "bg-go-soft text-go",
  active: "bg-ink text-paper",
  returned: "bg-board-deep text-ink-soft",
  declined: "bg-board-deep text-ink-soft",
  cancelled: "bg-board-deep text-ink-soft",
  overdue: "bg-stop text-paper",
  available: "bg-go-soft text-go",
  on_loan: "bg-board-deep text-ink-soft",
};

export function StatusPill({ status, overdue = false }: { status: LoanStatus; overdue?: boolean }) {
  const key = overdue ? "overdue" : status;
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[13px] font-semibold ${STATUS_STYLE[key]}`}>
      {overdue ? "Overdue" : STATUS_LABEL[status]}
    </span>
  );
}

export function AvailabilityPill({ availability }: { availability: "available" | "on_loan" }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[13px] font-semibold ${STATUS_STYLE[availability]}`}>
      {availability === "available" ? "Available" : "On loan"}
    </span>
  );
}

export function TrustedBadge() {
  return (
    <span
      title="Marked as a Trusted Lender by the LendLoop team"
      className="inline-flex items-center gap-1 rounded-full bg-tool/30 px-2 py-0.5 text-xs font-semibold text-ink"
    >
      <svg aria-hidden viewBox="0 0 16 16" className="h-3 w-3 fill-current">
        <path d="M8 1l2 4.2 4.6.6-3.4 3.2.9 4.6L8 11.4 3.9 13.6l.9-4.6L1.4 5.8 6 5.2z" />
      </svg>
      Trusted Lender
    </span>
  );
}

type Activity = { kind: "notification" | "reminder"; status: "sent" | "failed"; detail: string; createdAt: number };

/** The latest automation events on a loan, e.g. "Reminder sent 2 days ago". */
export function ActivityLine({ activity }: { activity: Activity[] }) {
  if (activity.length === 0) return null;
  return (
    <ul className="mt-3 space-y-1 border-t border-board-deep pt-3 text-[13px]" aria-label="Automation activity">
      {activity.map((a, i) => (
        <li key={i} className={`flex gap-2 ${a.status === "failed" ? "text-stop" : "text-ink-soft"}`}>
          <span aria-hidden className="w-3 shrink-0 font-bold">
            {a.status === "failed" ? "!" : "✓"}
          </span>
          <span className="min-w-0 flex-1">{a.detail}</span>
          <time className="shrink-0 whitespace-nowrap" dateTime={new Date(a.createdAt).toISOString()}>
            {timeAgo(a.createdAt)}
          </time>
        </li>
      ))}
    </ul>
  );
}

export function PageTitle({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <h1 className="type-wide text-2xl font-extrabold sm:text-3xl">{title}</h1>
      {children}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-2xl border-2 border-dashed border-board-deep px-6 py-12 text-center text-ink-soft">
      {children}
    </div>
  );
}

export function Loading() {
  return <p className="py-12 text-center text-ink-soft">Loading…</p>;
}
