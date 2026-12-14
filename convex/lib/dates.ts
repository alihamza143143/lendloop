// Calendar-date helpers. Loans use "YYYY-MM-DD" strings: they sort and compare
// correctly as text, and a pickup date doesn't move when time zones differ.

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

export function isValidDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  // Rejects things like 2026-02-31 that Date would silently roll over.
  return !Number.isNaN(parsed.getTime()) && toDateString(parsed) === value;
}

export function toDateString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function todayUtc(nowMs: number = Date.now()): string {
  return toDateString(new Date(nowMs));
}

export function addDays(value: string, days: number): string {
  return toDateString(new Date(Date.parse(`${value}T00:00:00Z`) + days * DAY_MS));
}

/** Whole days from a to b (b - a). */
export function daysBetween(a: string, b: string): number {
  return Math.round(
    (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS,
  );
}

/** Two inclusive date ranges share at least one day. */
export function rangesOverlap(
  a: { startDate: string; endDate: string },
  b: { startDate: string; endDate: string },
): boolean {
  return a.startDate <= b.endDate && b.startDate <= a.endDate;
}
