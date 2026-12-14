"use client";

import { useUser } from "@clerk/nextjs";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { api } from "@/convex/_generated/api";

/**
 * Makes sure the signed-in user has a row in Convex, then returns it.
 * Returns undefined while loading, "error" if the account couldn't be set up.
 */
export function useStoreUser() {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const { user } = useUser();
  const store = useMutation(api.users.store);
  const me = useQuery(api.users.me, isAuthenticated ? {} : "skip");
  const [state, setState] = useState<"idle" | "stored" | "error">("idle");

  useEffect(() => {
    if (!isAuthenticated || state !== "idle") return;
    store({ firstName: user?.firstName ?? undefined })
      .then(() => setState("stored"))
      .catch(() => setState("error"));
  }, [isAuthenticated, state, store, user?.firstName]);

  if (state === "error") return "error" as const;
  // These pages are only reachable signed in (see app/(app)/layout.tsx), so if
  // Convex finished loading without a token, the sign-in couldn't be confirmed.
  if (!isLoading && !isAuthenticated) return "error" as const;
  if (isLoading || (isAuthenticated && (state !== "stored" || me === undefined))) return undefined;
  return me ?? null;
}
