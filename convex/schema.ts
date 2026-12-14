import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import {
  automationKind,
  automationStatus,
  category,
  condition,
  loanStatus,
  role,
} from "./lib/validators";

export default defineSchema({
  // One row per Clerk user. Role and the trusted flag live here, never in the
  // client, so every permission check reads them from the database.
  users: defineTable({
    clerkId: v.string(),
    firstName: v.string(),
    role,
    trustedLender: v.boolean(),
    createdAt: v.number(),
  }).index("by_clerkId", ["clerkId"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category,
    condition,
    description: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
    // Soft delete: loan history keeps pointing at a real row.
    removedAt: v.optional(v.number()),
    removedBy: v.optional(v.id("users")),
  })
    .index("by_owner", ["ownerId"])
    .index("by_category", ["category"]),

  loans: defineTable({
    toolId: v.id("tools"),
    borrowerId: v.id("users"),
    lenderId: v.id("users"),
    // Plain calendar dates (YYYY-MM-DD) so time zones can't shift a booking.
    startDate: v.string(),
    endDate: v.string(),
    status: loanStatus,
    createdAt: v.number(),
    decidedAt: v.optional(v.number()),
    handedOverAt: v.optional(v.number()),
    returnedAt: v.optional(v.number()),
  })
    .index("by_tool", ["toolId"])
    .index("by_borrower", ["borrowerId"])
    .index("by_lender", ["lenderId"])
    .index("by_status", ["status"]),

  // Every notification or reminder attempt, successful or not, lands here so
  // nothing fails silently. idempotencyKey is unique (enforced in
  // lib/automation.ts inside a transaction).
  automationEvents: defineTable({
    loanId: v.id("loans"),
    kind: automationKind,
    status: automationStatus,
    detail: v.string(),
    idempotencyKey: v.string(),
    createdAt: v.number(),
  })
    .index("by_idempotencyKey", ["idempotencyKey"])
    .index("by_loan", ["loanId"]),
});
