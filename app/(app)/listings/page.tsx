"use client";

import { useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import { CATEGORY_LABEL, CONDITION_LABEL, formatRange } from "@/components/labels";
import { ToolForm } from "@/components/ToolForm";
import { ActionButton, AvailabilityPill, Button, Empty, Loading, PageTitle } from "@/components/ui";

export default function ListingsPage() {
  const tools = useQuery(api.tools.listMine);
  const create = useMutation(api.tools.create);
  const update = useMutation(api.tools.update);
  const remove = useMutation(api.tools.remove);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);

  return (
    <>
      <PageTitle title="My listings">
        {!adding && (
          <Button variant="primary" onClick={() => setAdding(true)}>
            List a tool
          </Button>
        )}
      </PageTitle>

      {adding && (
        <section className="mb-8 rounded-2xl bg-paper p-5 ring-1 ring-ink/10" aria-label="New listing">
          <h2 className="mb-4 text-lg font-bold">What can you lend?</h2>
          <ToolForm
            submitLabel="List this tool"
            onSubmit={async (input) => {
              await create(input);
              setAdding(false);
            }}
            onCancel={() => setAdding(false)}
          />
        </section>
      )}

      {tools === undefined || tools === null ? (
        <Loading />
      ) : tools.length === 0 ? (
        !adding && <Empty>You haven&apos;t listed anything yet. List a tool so neighbours can ask for it.</Empty>
      ) : (
        <ul className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {tools.map((tool) => (
            <li key={tool.id} className="rounded-2xl bg-paper p-5 ring-1 ring-ink/10" data-testid="my-tool">
              {editing === tool.id ? (
                <ToolForm
                  initial={tool}
                  submitLabel="Save changes"
                  onSubmit={async (input) => {
                    await update({ toolId: tool.id, ...input });
                    setEditing(null);
                  }}
                  onCancel={() => setEditing(null)}
                />
              ) : (
                <>
                  <div className="flex items-start justify-between gap-3">
                    <h2 className="min-w-0 text-lg font-bold">{tool.name}</h2>
                    <AvailabilityPill availability={tool.availability} />
                  </div>
                  <p className="mt-1 text-sm text-ink-soft">
                    {CATEGORY_LABEL[tool.category]}, {CONDITION_LABEL[tool.condition].toLowerCase()}
                  </p>
                  {tool.description && <p className="mt-3 text-[15px] leading-relaxed">{tool.description}</p>}
                  {tool.bookings.length > 0 && (
                    <p className="mt-2 text-sm text-ink-soft">
                      Booked: {tool.bookings.map((b) => formatRange(b.startDate, b.endDate)).join(", ")}
                    </p>
                  )}
                  {tool.pendingRequests > 0 && (
                    <p className="mt-2 text-sm font-semibold">
                      <Link href="/incoming" className="inline-flex min-h-11 items-center underline underline-offset-4">
                        {tool.pendingRequests} request{tool.pendingRequests > 1 ? "s" : ""} waiting for you
                      </Link>
                    </p>
                  )}
                  <div className="mt-4 flex flex-wrap items-start gap-2">
                    <Button onClick={() => setEditing(tool.id)}>Edit</Button>
                    <ActionButton
                      variant="danger"
                      confirm={`Delete "${tool.name}"? Open requests for it will be cancelled.`}
                      run={() => remove({ toolId: tool.id })}
                    >
                      Delete
                    </ActionButton>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
