import { ConvexError } from "convex/values";
import type { Category, Condition, LoanStatus } from "@/convex/lib/validators";

export { CATEGORIES, CONDITIONS, LIMITS } from "@/convex/lib/validators";

export const CATEGORY_LABEL: Record<Category, string> = {
  power_tools: "Power tools",
  hand_tools: "Hand tools",
  garden: "Garden",
  kitchen: "Kitchen",
  camping: "Camping",
  cleaning: "Cleaning",
  other: "Other",
};

export const CONDITION_LABEL: Record<Condition, string> = {
  new: "Like new",
  good: "Good",
  fair: "Fair",
  worn: "Well used",
};

export const STATUS_LABEL: Record<LoanStatus, string> = {
  requested: "Waiting for answer",
  approved: "Approved",
  declined: "Declined",
  active: "Out on loan",
  returned: "Returned",
  cancelled: "Cancelled",
};

const shortDate = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

/** "20 Dec" for a YYYY-MM-DD string (treated as a calendar date, no time zone shift). */
export function formatDay(value: string) {
  return shortDate.format(new Date(`${value}T00:00:00Z`));
}

export function formatRange(start: string, end: string) {
  return start === end ? formatDay(start) : `${formatDay(start)} to ${formatDay(end)}`;
}

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

/** "2 days ago", "just now". */
export function timeAgo(ms: number, now = Date.now()) {
  const seconds = Math.round((ms - now) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 45) return "just now";
  if (abs < 3600) return relative.format(Math.round(seconds / 60), "minute");
  if (abs < 86400) return relative.format(Math.round(seconds / 3600), "hour");
  return relative.format(Math.round(seconds / 86400), "day");
}

/** The message from a ConvexError, or a generic line for anything unexpected. */
export function errorMessage(error: unknown) {
  if (error instanceof ConvexError) {
    const data = error.data as { message?: string } | string;
    return typeof data === "string" ? data : (data.message ?? "Something went wrong.");
  }
  return "Something went wrong. Please try again.";
}

/** Local calendar date as YYYY-MM-DD, for date inputs. */
export function localIsoDay(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
