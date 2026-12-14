import { v, type Infer } from "convex/values";

export const CATEGORIES = [
  "power_tools",
  "hand_tools",
  "garden",
  "kitchen",
  "camping",
  "cleaning",
  "other",
] as const;

export const CONDITIONS = ["new", "good", "fair", "worn"] as const;

export const LOAN_STATUSES = [
  "requested",
  "approved",
  "declined",
  "active",
  "returned",
  "cancelled",
] as const;

export const role = v.union(v.literal("admin"), v.literal("user"));
export const category = v.union(...CATEGORIES.map((c) => v.literal(c)));
export const condition = v.union(...CONDITIONS.map((c) => v.literal(c)));
export const loanStatus = v.union(...LOAN_STATUSES.map((s) => v.literal(s)));

export const automationKind = v.union(
  v.literal("notification"),
  v.literal("reminder"),
);
export const automationStatus = v.union(
  v.literal("sent"),
  v.literal("failed"),
);

export type Role = Infer<typeof role>;
export type Category = Infer<typeof category>;
export type Condition = Infer<typeof condition>;
export type LoanStatus = Infer<typeof loanStatus>;
export type AutomationKind = Infer<typeof automationKind>;
export type AutomationStatus = Infer<typeof automationStatus>;

// Input limits, checked in mutations (the UI mirrors them but is not trusted).
export const LIMITS = {
  nameMax: 60,
  descriptionMax: 300,
  maxLoanDays: 30,
  maxDaysAhead: 180,
} as const;
