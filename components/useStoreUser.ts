"use client";

import { useUser } from "@clerk/nextjs";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { api } from "@/convex/_generated/api";

/**
 * Makes sure the signed-in user has a row in Convex, then returns it.
 * Returns undefined while loading.
 */
export function useStoreUser() {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const { user } = useUser();
  const store = useMutation(api.users.store);
  const me = useQuery(api.users.me, isAuthenticated ? {} : "skip");
  const [stored, setStored] = useState(false);

  useEffect(() => {
    if (!isAuthenticated || stored) return;
    store({ firstName: user?.firstName ?? undefined })
      .then(() => setStored(true))
      .catch(() => setStored(false));
  }, [isAuthenticated, stored, store, user?.firstName]);

  if (isLoading || (isAuthenticated && (!stored || me === undefined))) return undefined;
  return me ?? null;
}
