import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import {
  getCurrentUser,
  requireToolOwner,
  requireToolRemover,
  requireUser,
} from "./lib/auth";
import { fail } from "./lib/errors";
import { toolLoanState } from "./lib/loanState";
import { closeOpenLoansForRemovedTool } from "./lib/loanTransitions";
import { category, condition, LIMITS } from "./lib/validators";

function cleanText(value: string, field: string, min: number, max: number) {
  const trimmed = value.trim().replace(/\s+/g, " ");
  if (trimmed.length < min || trimmed.length > max) {
    fail("INVALID_INPUT", `${field} must be ${min} to ${max} characters.`);
  }
  return trimmed;
}

const toolFields = {
  name: v.string(),
  category,
  condition,
  description: v.string(),
};

function cleanToolInput(args: {
  name: string;
  description: string;
}) {
  return {
    name: cleanText(args.name, "Name", 2, LIMITS.nameMax),
    description: cleanText(args.description, "Description", 0, LIMITS.descriptionMax),
  };
}

/**
 * Public, no sign-in needed. Returns only what a visitor needs: the tool's
 * name and category, for tools that are listed and not out on loan right now.
 * No owner id, no owner name, no description, no dates.
 */
export const listPublic = query({
  args: {},
  handler: async (ctx) => {
    const tools = await ctx.db.query("tools").collect();
    const visible: { id: string; name: string; category: Doc<"tools">["category"] }[] = [];
    for (const tool of tools) {
      if (tool.removedAt !== undefined) continue;
      const { onLoan } = await toolLoanState(ctx, tool._id);
      if (!onLoan) visible.push({ id: tool._id, name: tool.name, category: tool.category });
    }
    return visible.sort((a, b) => a.name.localeCompare(b.name));
  },
});

/** Signed-in board: every listed tool with availability, optional category filter. */
export const listBoard = query({
  args: { category: v.optional(category) },
  handler: async (ctx, args) => {
    const me = await getCurrentUser(ctx);
    if (!me) return null;

    const tools = args.category
      ? await ctx.db
          .query("tools")
          .withIndex("by_category", (q) => q.eq("category", args.category!))
          .collect()
      : await ctx.db.query("tools").collect();

    const rows = [];
    for (const tool of tools) {
      if (tool.removedAt !== undefined) continue;
      const owner = await ctx.db.get(tool.ownerId);
      const { onLoan, bookings, loans } = await toolLoanState(ctx, tool._id);
      const myOpenRequest = loans.find(
        (l) =>
          l.borrowerId === me._id &&
          (l.status === "requested" || l.status === "approved" || l.status === "active"),
      );
      rows.push({
        id: tool._id,
        name: tool.name,
        category: tool.category,
        condition: tool.condition,
        description: tool.description,
        // Signed-in neighbours see a first name and the trusted badge only.
        owner: {
          firstName: owner?.firstName ?? "Neighbor",
          trustedLender: owner?.trustedLender ?? false,
        },
        isMine: tool.ownerId === me._id,
        availability: onLoan ? ("on_loan" as const) : ("available" as const),
        bookings,
        myOpenRequestStatus: myOpenRequest?.status ?? null,
      });
    }
    return rows.sort((a, b) => a.name.localeCompare(b.name));
  },
});

/** The signed-in user's own listings. */
export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const me = await getCurrentUser(ctx);
    if (!me) return null;
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", me._id))
      .collect();
    const rows = [];
    for (const tool of tools) {
      if (tool.removedAt !== undefined) continue;
      const { onLoan, bookings, loans } = await toolLoanState(ctx, tool._id);
      rows.push({
        id: tool._id,
        name: tool.name,
        category: tool.category,
        condition: tool.condition,
        description: tool.description,
        availability: onLoan ? ("on_loan" as const) : ("available" as const),
        bookings,
        pendingRequests: loans.filter((l) => l.status === "requested").length,
      });
    }
    return rows.sort((a, b) => b.id.localeCompare(a.id));
  },
});

export const create = mutation({
  args: toolFields,
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const now = Date.now();
    return await ctx.db.insert("tools", {
      ownerId: user._id,
      category: args.category,
      condition: args.condition,
      ...cleanToolInput(args),
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const update = mutation({
  args: { toolId: v.id("tools"), ...toolFields },
  handler: async (ctx, args) => {
    const { tool } = await requireToolOwner(ctx, args.toolId);
    await ctx.db.patch(tool._id, {
      category: args.category,
      condition: args.condition,
      ...cleanToolInput(args),
      updatedAt: Date.now(),
    });
  },
});

/**
 * Owner deletes their listing, or an admin removes any listing. Soft delete:
 * open requests and confirmed bookings are cancelled (and the borrowers are
 * notified). A tool that is physically out on loan can't be removed by its
 * owner until it comes back.
 */
export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, args) => {
    const { user, tool } = await requireToolRemover(ctx, args.toolId);
    const { loans } = await toolLoanState(ctx, tool._id);
    const isOwner = tool.ownerId === user._id;
    if (isOwner && loans.some((l) => l.status === "active")) {
      fail("CONFLICT", "This tool is out on loan. Mark it returned first.");
    }
    await ctx.db.patch(tool._id, { removedAt: Date.now(), removedBy: user._id });
    await closeOpenLoansForRemovedTool(ctx, loans);
  },
});
