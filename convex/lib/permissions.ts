import type { Doc } from "../_generated/dataModel";

// Pure permission rules. No database access here, so each rule is easy to read
// and easy to unit test. lib/auth.ts loads the records and calls these.

type User = Pick<Doc<"users">, "_id" | "role">;
type Tool = Pick<Doc<"tools">, "ownerId" | "removedAt">;
type Loan = Pick<Doc<"loans">, "borrowerId" | "lenderId">;

export const isAdmin = (user: User) => user.role === "admin";

/** Only the owner edits a listing. Admins moderate (remove) but don't edit. */
export const canEditTool = (user: User, tool: Tool) =>
  tool.removedAt === undefined && tool.ownerId === user._id;

/** The owner can delete their own listing; an admin can remove any listing. */
export const canRemoveTool = (user: User, tool: Tool) =>
  tool.removedAt === undefined && (tool.ownerId === user._id || isAdmin(user));

/** You can't borrow your own tool or a removed one. */
export const canRequestTool = (user: User, tool: Tool) =>
  tool.removedAt === undefined && tool.ownerId !== user._id;

/** Approve, decline, hand over and mark returned belong to the lender only. */
export const isLender = (user: User, loan: Loan) => loan.lenderId === user._id;

/** Cancelling a request belongs to the borrower only. */
export const isBorrower = (user: User, loan: Loan) =>
  loan.borrowerId === user._id;

/** Someone involved in the loan (used for reading loan details). */
export const isParticipant = (user: User, loan: Loan) =>
  isLender(user, loan) || isBorrower(user, loan);
