"use client";

import { ClerkLoading, Show, SignInButton } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import Link from "next/link";
import { api } from "@/convex/_generated/api";
import { CATEGORY_LABEL } from "@/components/labels";

const cta =
  "inline-flex min-h-12 items-center justify-center rounded-full bg-tool px-6 text-base font-bold text-ink hover:bg-tool-deep";

export default function PublicHome() {
  // Public query: returns tool name and category only, no owner details.
  const tools = useQuery(api.tools.listPublic);

  return (
    <div className="min-h-dvh">
      <section className="pegboard border-b border-board-deep pt-[env(safe-area-inset-top)]">
        <div className="mx-auto max-w-6xl px-[max(1.25rem,env(safe-area-inset-left))] pb-14 pt-10 sm:pb-20 sm:pt-16">
          <p className="text-[15px] font-semibold text-ink-soft">A tool-lending board for your street</p>
          <h1 className="type-wide mt-3 text-[clamp(3rem,13vw,8.5rem)] font-black leading-[0.9] tracking-tight">
            LendLoop
          </h1>
          <p className="mt-5 max-w-xl text-xl font-medium leading-snug sm:text-2xl">
            Borrow what you need. Lend what you don&apos;t.
          </p>
          <p className="mt-3 max-w-xl text-base leading-relaxed text-ink-soft">
            List the ladder in your shed, ask a neighbour for their hedge trimmer, and get a nudge
            when something is due back.
          </p>
          <div className="mt-8">
            {/* Holds the button's place while Clerk loads, so the page doesn't jump. */}
            <ClerkLoading>
              <span aria-hidden className={`${cta} opacity-60`}>
                Sign in to lend or borrow
              </span>
            </ClerkLoading>
            <Show when="signed-out">
              <SignInButton mode="modal" forceRedirectUrl="/board">
                <button className={cta}>Sign in to lend or borrow</button>
              </SignInButton>
            </Show>
            <Show when="signed-in">
              <Link href="/board" className={cta}>
                Open the board
              </Link>
            </Show>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="available-heading"
        className="mx-auto max-w-6xl px-[max(1.25rem,env(safe-area-inset-left))] py-10 pb-[max(2.5rem,env(safe-area-inset-bottom))]"
      >
        <h2 id="available-heading" className="type-wide text-2xl font-extrabold">
          Available right now
        </h2>
        <p className="mt-1 text-ink-soft">Sign in to see details and ask to borrow.</p>

        {tools === undefined ? (
          <p className="py-10 text-ink-soft">Loading tools…</p>
        ) : tools.length === 0 ? (
          <p className="py-10 text-ink-soft">Nothing listed yet. Be the first to lend something.</p>
        ) : (
          <ul className="mt-6 grid grid-cols-1 gap-x-8 sm:grid-cols-2 lg:grid-cols-3" data-testid="public-tools">
            {tools.map((tool) => (
              <li
                key={tool.id}
                className="flex min-h-14 items-center justify-between gap-3 border-b border-board-deep py-3"
              >
                <span className="min-w-0 truncate text-lg font-semibold">{tool.name}</span>
                <span className="shrink-0 rounded-full bg-paper px-3 py-1 text-sm text-ink-soft">
                  {CATEGORY_LABEL[tool.category]}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
