"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { Category } from "@/convex/lib/validators";
import { useMe } from "@/components/AppShell";
import {
  CATEGORIES,
  CATEGORY_LABEL,
  CONDITION_LABEL,
  errorMessage,
  formatRange,
  localIsoDay,
  STATUS_LABEL,
} from "@/components/labels";
import { ActionButton, AvailabilityPill, Button, Empty, Loading, PageTitle, TrustedBadge } from "@/components/ui";

const dateField =
  "mt-1 block w-full min-h-11 rounded-xl border border-ink/20 bg-paper px-3 py-2 text-base focus:border-ink focus:outline-none";

function RequestForm({ toolId, onDone }: { toolId: Id<"tools">; onDone: () => void }) {
  const request = useMutation(api.loans.request);
  const [startDate, setStart] = useState(localIsoDay(1));
  const [endDate, setEnd] = useState(localIsoDay(3));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-board p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          await request({ toolId, startDate, endDate });
          onDone();
        } catch (err) {
          setError(errorMessage(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className="block text-sm font-semibold">
        From
        <input type="date" className={dateField} required min={localIsoDay(0)} value={startDate} onChange={(e) => setStart(e.target.value)} />
      </label>
      <label className="block text-sm font-semibold">
        Until
        <input type="date" className={dateField} required min={startDate} value={endDate} onChange={(e) => setEnd(e.target.value)} />
      </label>
      {error && (
        <p role="alert" className="col-span-2 text-sm text-stop">
          {error}
        </p>
      )}
      <div className="col-span-2 flex flex-wrap gap-2">
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? "Sending…" : "Send request"}
        </Button>
        <Button type="button" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export default function BoardPage() {
  const me = useMe();
  const [category, setCategory] = useState<Category | "">("");
  const [asking, setAsking] = useState<string | null>(null);
  const tools = useQuery(api.tools.listBoard, category ? { category } : {});
  const remove = useMutation(api.tools.remove);

  const chip = (active: boolean) =>
    `inline-flex min-h-11 items-center rounded-full px-4 text-[15px] font-semibold ${
      active ? "bg-ink text-paper" : "bg-paper text-ink-soft ring-1 ring-inset ring-ink/15 hover:text-ink"
    }`;

  return (
    <>
      <PageTitle title="Tools on the board" />

      {/* Phones: a compact select. Larger screens: one-tap chips. */}
      <label className="mb-5 block md:hidden">
        <span className="text-sm font-semibold">Category</span>
        <select
          className={dateField}
          value={category}
          onChange={(e) => setCategory(e.target.value as Category | "")}
        >
          <option value="">All categories</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABEL[c]}
            </option>
          ))}
        </select>
      </label>
      <div role="group" aria-label="Filter by category" className="mb-6 hidden flex-wrap gap-2 md:flex">
        <button className={chip(category === "")} aria-pressed={category === ""} onClick={() => setCategory("")}>
          All
        </button>
        {CATEGORIES.map((c) => (
          <button key={c} className={chip(category === c)} aria-pressed={category === c} onClick={() => setCategory(c)}>
            {CATEGORY_LABEL[c]}
          </button>
        ))}
      </div>

      {tools === undefined || tools === null ? (
        <Loading />
      ) : tools.length === 0 ? (
        <Empty>{category ? "Nothing in this category yet." : "No tools listed yet. Add one from My listings."}</Empty>
      ) : (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {tools.map((tool) => (
            <li key={tool.id} className="flex flex-col rounded-2xl bg-paper p-5 ring-1 ring-ink/10" data-testid="board-tool">
              <div className="flex items-start justify-between gap-3">
                <h2 className="min-w-0 text-lg font-bold leading-snug">{tool.name}</h2>
                <AvailabilityPill availability={tool.availability} />
              </div>
              <p className="mt-1 text-sm text-ink-soft">
                {CATEGORY_LABEL[tool.category]}, {CONDITION_LABEL[tool.condition].toLowerCase()}
              </p>
              {tool.description && <p className="mt-3 text-[15px] leading-relaxed">{tool.description}</p>}
              <p className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                {tool.isMine ? (
                  <span className="font-semibold">Your listing</span>
                ) : (
                  <span>Lent by {tool.owner.firstName}</span>
                )}
                {tool.owner.trustedLender && <TrustedBadge />}
              </p>
              {tool.bookings.length > 0 && (
                <p className="mt-2 text-sm text-ink-soft">
                  Booked: {tool.bookings.map((b) => formatRange(b.startDate, b.endDate)).join(", ")}
                </p>
              )}

              <div className="mt-auto pt-4">
                {asking === tool.id ? (
                  <RequestForm toolId={tool.id as Id<"tools">} onDone={() => setAsking(null)} />
                ) : (
                  <div className="flex flex-wrap items-start gap-2">
                    {!tool.isMine && tool.myOpenRequestStatus && (
                      <p className="text-sm font-semibold text-ink-soft">
                        Your request: {STATUS_LABEL[tool.myOpenRequestStatus].toLowerCase()}
                      </p>
                    )}
                    {!tool.isMine && !tool.myOpenRequestStatus && (
                      <Button variant="primary" onClick={() => setAsking(tool.id)}>
                        Ask to borrow
                      </Button>
                    )}
                    {me.role === "admin" && !tool.isMine && (
                      <ActionButton
                        variant="danger"
                        confirm={`Remove "${tool.name}" from the board? Open requests will be cancelled.`}
                        run={() => remove({ toolId: tool.id as Id<"tools"> })}
                      >
                        Remove listing
                      </ActionButton>
                    )}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
