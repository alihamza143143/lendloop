import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { getCurrentUser } from "./lib/auth";
import { fail } from "./lib/errors";

/** Admin Clerk ids come from the ADMIN_CLERK_IDS env var (comma separated). */
function isBootstrapAdmin(clerkId: string): boolean {
  return (process.env.ADMIN_CLERK_IDS ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean)
    .includes(clerkId);
}

function cleanFirstName(value: string | undefined): string {
  const trimmed = (value ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
  return trimmed || "Neighbor";
}

/**
 * Called by the client after sign-in. Creates the user's row on first visit.
 * The Clerk id comes from the verified token. The client may suggest a first
 * name for display only; it can never set a role or trusted flag.
 */
export const store = mutation({
  args: { firstName: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) fail("UNAUTHENTICATED", "Please sign in first.");

    const firstName = cleanFirstName(identity.givenName ?? args.firstName);
    const existing = await getCurrentUser(ctx);

    if (existing) {
      const patch: { firstName?: string; role?: "admin" } = {};
      if (existing.firstName !== firstName) patch.firstName = firstName;
      // Promotion only: removing an id from the env var does not demote, so a
      // config mistake can't silently lock every admin out.
      if (existing.role !== "admin" && isBootstrapAdmin(identity.subject)) {
        patch.role = "admin";
      }
      if (Object.keys(patch).length > 0) await ctx.db.patch(existing._id, patch);
      return existing._id;
    }

    return await ctx.db.insert("users", {
      clerkId: identity.subject,
      firstName,
      role: isBootstrapAdmin(identity.subject) ? "admin" : "user",
      trustedLender: false,
      createdAt: Date.now(),
    });
  },
});

/** The signed-in user's own profile, or null. Never returns the Clerk id. */
export const me = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    return {
      _id: user._id,
      firstName: user.firstName,
      role: user.role,
      trustedLender: user.trustedLender,
    };
  },
});
