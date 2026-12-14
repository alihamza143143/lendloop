"use client";

import { UserButton } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, type ReactNode } from "react";
import { api } from "@/convex/_generated/api";
import { useStoreUser } from "./useStoreUser";

type Me = Exclude<ReturnType<typeof useStoreUser>, undefined | null | "error">;
const MeContext = createContext<Me | null>(null);

/** The signed-in user (role, trusted flag). Only rendered once it's loaded. */
export function useMe() {
  const me = useContext(MeContext);
  if (!me) throw new Error("useMe must be used inside AppShell");
  return me;
}

const NAV = [
  { href: "/board", label: "Board" },
  { href: "/listings", label: "My listings", short: "Listings" },
  { href: "/requests", label: "My requests", short: "Requests" },
  { href: "/incoming", label: "Incoming", short: "Incoming" },
];

function NavLinks({ isAdmin, pending, compact }: { isAdmin: boolean; pending: number; compact: boolean }) {
  const pathname = usePathname();
  const items = isAdmin ? [...NAV, { href: "/admin", label: "Admin" }] : NAV;
  return items.map((item) => {
    const active = pathname.startsWith(item.href);
    const label = compact ? (item.short ?? item.label) : item.label;
    return (
      <Link
        key={item.href}
        href={item.href}
        aria-current={active ? "page" : undefined}
        className={
          compact
            ? `relative flex min-h-14 flex-1 flex-col items-center justify-center px-1 text-[13px] font-semibold ${
                active ? "text-ink" : "text-ink-soft"
              }`
            : `relative inline-flex min-h-11 items-center rounded-full px-4 text-[15px] font-semibold ${
                active ? "bg-ink text-paper" : "text-ink-soft hover:bg-board-deep"
              }`
        }
      >
        {compact && active && <span className="absolute inset-x-3 top-0 h-1 rounded-b bg-tool" />}
        <span>{label}</span>
        {item.href === "/incoming" && pending > 0 && (
          <span
            aria-label={`${pending} waiting`}
            className={`${compact ? "absolute right-1/2 top-1.5 translate-x-7" : "ml-2"} inline-flex min-w-5 items-center justify-center rounded-full bg-tool px-1.5 text-xs font-bold text-ink`}
          >
            {pending}
          </span>
        )}
      </Link>
    );
  });
}

export function AppShell({ children }: { children: ReactNode }) {
  const stored = useStoreUser();
  const me = stored === "error" ? null : stored;
  const incoming = useQuery(api.loans.incoming, me ? {} : "skip");
  const pending = incoming?.filter((l) => l.status === "requested").length ?? 0;
  const isAdmin = me?.role === "admin";

  return (
    <div className="min-h-dvh pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0">
      <header className="sticky top-0 z-20 border-b border-board-deep bg-board/95 backdrop-blur pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex max-w-6xl items-center gap-4 px-[max(1rem,env(safe-area-inset-left))] py-2">
          <Link href="/board" className="type-wide text-xl font-extrabold tracking-tight">
            LendLoop
          </Link>
          <nav aria-label="Main" className="hidden flex-1 items-center gap-1 md:flex">
            <NavLinks isAdmin={isAdmin} pending={pending} compact={false} />
          </nav>
          <div className="ml-auto flex items-center gap-3">
            {me && (
              <span className="hidden text-sm text-ink-soft sm:inline">
                {me.firstName}
                {me.role === "admin" && " (admin)"}
              </span>
            )}
            <div className="flex min-h-11 min-w-11 items-center justify-center">
              <UserButton />
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-[max(1rem,env(safe-area-inset-left))] py-6">
        {stored === "error" ? (
          <p role="alert" className="py-16 text-center text-stop">
            We couldn&apos;t confirm your sign-in. Reload the page to try again.
          </p>
        ) : me === undefined ? (
          <p className="py-16 text-center text-ink-soft">Loading your account…</p>
        ) : me === null ? (
          <p className="py-16 text-center text-ink-soft">Setting up your account…</p>
        ) : (
          <MeContext.Provider value={me}>{children}</MeContext.Provider>
        )}
      </main>

      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-20 flex border-t border-board-deep bg-paper pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        <NavLinks isAdmin={isAdmin} pending={pending} compact />
      </nav>
    </div>
  );
}
