import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { fail } from "./errors";
import {
  canEditTool,
  canRemoveTool,
  isAdmin,
  isBorrower,
  isLender,
} from "./permissions";

// Every query and mutation that needs a user goes through these helpers.
// Identity comes only from the verified Clerk token (ctx.auth); the client
// never sends a user id or a role.

/** The signed-in user's row, or null if signed out or not stored yet. */
export async function getCurrentUser(
  ctx: QueryCtx,
): Promise<Doc<"users"> | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return await ctx.db
    .query("users")
    .withIndex("by_clerkId", (q) => q.eq("clerkId", identity.subject))
    .unique();
}

export async function requireUser(ctx: QueryCtx): Promise<Doc<"users">> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) fail("UNAUTHENTICATED", "Please sign in first.");
  const user = await getCurrentUser(ctx);
  if (!user) fail("UNAUTHENTICATED", "Your account is still being set up.");
  return user;
}

export async function requireAdmin(ctx: QueryCtx): Promise<Doc<"users">> {
  const user = await requireUser(ctx);
  if (!isAdmin(user)) fail("FORBIDDEN", "Only admins can do that.");
  return user;
}

async function loadTool(ctx: QueryCtx, toolId: Id<"tools">) {
  const tool = await ctx.db.get(toolId);
  if (!tool || tool.removedAt !== undefined) {
    fail("NOT_FOUND", "That tool is no longer listed.");
  }
  return tool;
}

/** The current user must own the tool (used for edits). */
export async function requireToolOwner(ctx: QueryCtx, toolId: Id<"tools">) {
  const user = await requireUser(ctx);
  const tool = await loadTool(ctx, toolId);
  if (!canEditTool(user, tool)) {
    fail("FORBIDDEN", "You can only change your own listings.");
  }
  return { user, tool };
}

/** The current user must own the tool or be an admin (used for removal). */
export async function requireToolRemover(ctx: QueryCtx, toolId: Id<"tools">) {
  const user = await requireUser(ctx);
  const tool = await loadTool(ctx, toolId);
  if (!canRemoveTool(user, tool)) {
    fail("FORBIDDEN", "You can only remove your own listings.");
  }
  return { user, tool };
}

async function loadLoan(ctx: QueryCtx, loanId: Id<"loans">) {
  const loan = await ctx.db.get(loanId);
  if (!loan) fail("NOT_FOUND", "That request no longer exists.");
  return loan;
}

/** The current user must be the lender (owner of the borrowed tool). */
export async function requireLender(ctx: QueryCtx, loanId: Id<"loans">) {
  const user = await requireUser(ctx);
  const loan = await loadLoan(ctx, loanId);
  if (!isLender(user, loan)) {
    fail("FORBIDDEN", "Only the tool's owner can do that.");
  }
  return { user, loan };
}

/** The current user must be the borrower on this loan. */
export async function requireBorrower(ctx: QueryCtx, loanId: Id<"loans">) {
  const user = await requireUser(ctx);
  const loan = await loadLoan(ctx, loanId);
  if (!isBorrower(user, loan)) {
    fail("FORBIDDEN", "Only the person who asked can do that.");
  }
  return { user, loan };
}
