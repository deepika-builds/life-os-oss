// Centralized date-string helpers. Always use these instead of
// `toISOString().split("T")[0]` / `slice(0, 10)` — those return the UTC
// date, which silently rolls back for users in positive UTC offsets
// (e.g. 6am IST = 12:30am UTC = wrong date on Vercel where TZ=UTC).

const FALLBACK_TZ = "Asia/Kolkata";

export function getUserTimezone(): string {
  return (
    process.env.NEXT_PUBLIC_USER_TZ ||
    process.env.USER_TZ ||
    FALLBACK_TZ
  );
}

// Returns YYYY-MM-DD in the configured user timezone.
export function localDateString(d: Date = new Date(), tz?: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz ?? getUserTimezone(),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

// True iff `value` is a REAL calendar date in YYYY-MM-DD form, proven by a
// round-trip through Date. Rejects both unparseable strings ("2026-13-40",
// which is NaN — the short-circuit also keeps toISOString from throwing) and
// rollover dates ("2026-02-30", which V8 silently parses as Mar 2 — a plain
// NaN check would store the raw string while any math used the rolled date).
// The round-trip is TZ-safe: bare YYYY-MM-DD strings parse as UTC midnight
// and toISOString reads back UTC, so the date never shifts.
export function isValidDateString(value: string): boolean {
  const d = new Date(value);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

// Returns the Monday of the calendar week containing `date` (YYYY-MM-DD in,
// YYYY-MM-DD out). Monday-start weeks: a Monday returns itself (idempotent),
// Sunday goes BACK 6 days to the week's Monday. Noon-anchored Date math per
// the house DST idiom (see shiftDate in lib/trends.ts): anchoring at 12:00
// keeps a ±1h DST jump from ever crossing a day boundary before the date
// string is re-derived.
export function mondayOf(date: string): string {
  const d = new Date(`${date}T12:00:00`);
  const day = d.getDay(); // 0 = Sunday … 6 = Saturday
  d.setDate(d.getDate() + (day === 0 ? -6 : 1 - day));
  return localDateString(d);
}

// Returns YYYY-MM-DD for the given offset in days (negative = past, positive = future).
export function localDateStringOffset(
  daysFromToday: number,
  tz?: string
): string {
  const d = new Date();
  d.setDate(d.getDate() + daysFromToday);
  return localDateString(d, tz);
}
