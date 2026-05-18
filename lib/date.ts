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

// Returns YYYY-MM-DD for the given offset in days (negative = past, positive = future).
export function localDateStringOffset(
  daysFromToday: number,
  tz?: string
): string {
  const d = new Date();
  d.setDate(d.getDate() + daysFromToday);
  return localDateString(d, tz);
}
