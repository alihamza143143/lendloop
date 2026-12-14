/// <reference types="vite/client" />
// Test-only file (the double dot in the name keeps Convex from deploying it).
import { convexTest } from "convex-test";
import { api } from "./_generated/api";
import schema from "./schema";

export const modules = import.meta.glob(["./**/*.*s", "!./**/*.test.ts"]);

export const ADMIN_ID = "user_admin";

export function setup() {
  process.env.ADMIN_CLERK_IDS = ADMIN_ID;
  process.env.LENDLOOP_HMAC_SECRET = "test-secret";
  process.env.N8N_LOAN_EVENT_WEBHOOK_URL = "http://n8n.test/webhook/lendloop-loan-event";
  return convexTest(schema, modules);
}

export type T = ReturnType<typeof setup>;

/** A signed-in user whose row exists (as if the app called users.store). */
export async function signIn(t: T, clerkId: string, firstName: string) {
  const as = t.withIdentity({ subject: clerkId, givenName: firstName });
  const userId = await as.mutation(api.users.store, {});
  return { as, userId };
}

export async function threeUsers(t: T) {
  return {
    alice: await signIn(t, "user_alice", "Alice"), // lender
    bob: await signIn(t, "user_bob", "Bob"), // borrower
    admin: await signIn(t, ADMIN_ID, "Ada"),
  };
}

export const drill = {
  name: "Cordless drill",
  category: "power_tools" as const,
  condition: "good" as const,
  description: "18V with two batteries.",
};

export function isoDay(offsetDays: number) {
  return new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);
}
