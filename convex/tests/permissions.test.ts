import { describe, expect, test } from "vitest";
import type { Id } from "../_generated/dataModel";
import {
  canEditTool,
  canRemoveTool,
  canRequestTool,
  isBorrower,
  isLender,
} from "../lib/permissions";

const alice = { _id: "alice" as Id<"users">, role: "user" as const };
const bob = { _id: "bob" as Id<"users">, role: "user" as const };
const admin = { _id: "admin" as Id<"users">, role: "admin" as const };
const alicesTool = { ownerId: alice._id, removedAt: undefined };
const removedTool = { ownerId: alice._id, removedAt: 1 };
const loan = { lenderId: alice._id, borrowerId: bob._id };

describe("permission rules", () => {
  test("only the owner can edit a tool, not other users and not admins", () => {
    expect(canEditTool(alice, alicesTool)).toBe(true);
    expect(canEditTool(bob, alicesTool)).toBe(false);
    expect(canEditTool(admin, alicesTool)).toBe(false);
    expect(canEditTool(alice, removedTool)).toBe(false);
  });

  test("the owner or an admin can remove a tool, nobody else", () => {
    expect(canRemoveTool(alice, alicesTool)).toBe(true);
    expect(canRemoveTool(admin, alicesTool)).toBe(true);
    expect(canRemoveTool(bob, alicesTool)).toBe(false);
  });

  test("you can't request your own tool or a removed tool", () => {
    expect(canRequestTool(bob, alicesTool)).toBe(true);
    expect(canRequestTool(alice, alicesTool)).toBe(false);
    expect(canRequestTool(bob, removedTool)).toBe(false);
  });

  test("lender and borrower roles on a loan are exact", () => {
    expect(isLender(alice, loan)).toBe(true);
    expect(isLender(bob, loan)).toBe(false);
    expect(isLender(admin, loan)).toBe(false);
    expect(isBorrower(bob, loan)).toBe(true);
    expect(isBorrower(alice, loan)).toBe(false);
  });
});
