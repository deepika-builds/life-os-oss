// ── Pure month-grid renderer for the Cycle HISTORY fold-out ────────────────
//
// No I/O, no Date.now() — every input is explicit (including `todayStr`) so
// this is trivially unit-testable and safe to call from a client component.
// Date arithmetic follows the fitness page's `last7Dates` idiom: anchor at
// noon on the local date string to dodge DST edge cases, then read the
// result back via `toISOString().slice(0, 10)`.

export interface MonthCell {
  date: string; // YYYY-MM-DD
  inMonth: boolean;
  period: boolean;
  predicted: boolean;
  today: boolean;
}

export interface Prediction {
  start: string; // YYYY-MM-DD
  days: number;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** Noon-anchored Date for a YYYY-MM-DD string (DST-safe per the fitness idiom). */
function noon(dateStr: string): Date {
  return new Date(`${dateStr}T12:00:00`);
}

function toDateStr(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function addDays(dateStr: string, delta: number): string {
  const d = noon(dateStr);
  d.setDate(d.getDate() + delta);
  return toDateStr(d);
}

/**
 * 42 cells (6 Sunday-start weeks) covering the given month.
 *
 * `entries` MUST be newest-first (the real getCycleEntries sort — verified
 * in lib/cycle.ts's Notion query and the Supabase adapter's order clause):
 * only `entries[0]` is treated as "the newest" for the open-entry rule
 * below.
 *
 * Rules:
 *   - `period`: a date is a period day if it falls within any entry's
 *     `periodStart..effectiveEnd` inclusive, where `effectiveEnd` is
 *     `periodEnd` when set; otherwise (an open/null-end entry) it's
 *     `todayStr` when this is the newest entry AND `todayStr >= periodStart`
 *     (the still-ongoing current period), else just `periodStart` (mark the
 *     start day only — an older open entry shouldn't happen in practice, but
 *     the rule is explicit).
 *   - `predicted`: a date within `prediction.start..(start + days - 1)`
 *     inclusive, EXCEPT a period day always wins — `predicted` is
 *     suppressed there.
 *   - `today`: date equals `todayStr`.
 */
export function monthGrid(
  year: number,
  month: number, // 1-12
  entries: { periodStart: string; periodEnd: string | null }[],
  prediction: Prediction | null,
  todayStr: string // injected for testability
): MonthCell[] {
  const firstOfMonth = `${year}-${pad2(month)}-01`;
  const startOffset = noon(firstOfMonth).getDay(); // 0 = Sunday
  const gridStart = addDays(firstOfMonth, -startOffset);

  const predictionEnd =
    prediction !== null ? addDays(prediction.start, prediction.days - 1) : null;

  const cells: MonthCell[] = [];
  for (let i = 0; i < 42; i++) {
    const dateStr = addDays(gridStart, i);
    const d = noon(dateStr);
    const inMonth = d.getMonth() + 1 === month && d.getFullYear() === year;

    const period = entries.some((entry, idx) => {
      let effectiveEnd: string;
      if (entry.periodEnd !== null) {
        effectiveEnd = entry.periodEnd;
      } else if (idx === 0 && todayStr >= entry.periodStart) {
        effectiveEnd = todayStr;
      } else {
        effectiveEnd = entry.periodStart;
      }
      return dateStr >= entry.periodStart && dateStr <= effectiveEnd;
    });

    const predicted =
      !period &&
      prediction !== null &&
      predictionEnd !== null &&
      dateStr >= prediction.start &&
      dateStr <= predictionEnd;

    cells.push({
      date: dateStr,
      inMonth,
      period,
      predicted,
      today: dateStr === todayStr,
    });
  }

  return cells;
}
