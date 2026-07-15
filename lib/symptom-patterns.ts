// ── Pure symptom-pattern math for the Cycle PATTERNS fold-out ──────────────
//
// No I/O, no Date.now() — every input (entries, cycles, occurrences) is
// caller-supplied, so this is trivially unit-testable. Mirrors
// lib/cycle-calendar.ts's "pure renderer, explicit inputs" shape.
//
// Date strings throughout are YYYY-MM-DD. `new Date("YYYY-MM-DD")` parses a
// bare date string as UTC midnight (see lib/date.ts's isValidDateString
// comment), so differencing two such strings via `.getTime()` yields an
// exact whole-day count with no DST correction needed — unlike
// lib/cycle-calendar.ts's noon-anchoring, which exists there only because it
// re-renders the result through `toISOString()` after local-time
// `setDate()` mutation. There's no such mutation here, so plain UTC-midnight
// diffing is both correct and simpler.

const MS_PER_DAY = 86_400_000;

/** Whole days between two YYYY-MM-DD strings (positive when `to` is later). */
function daysBetween(from: string, to: string): number {
  return Math.round((new Date(to).getTime() - new Date(from).getTime()) / MS_PER_DAY);
}

export interface SymptomFrequency {
  symptom: string;
  cycles: number;
  totalCycles: number;
}

/**
 * Prevalence of each logged symptom across cycles: for how many of the
 * user's `totalCycles` cycles did the symptom appear at least once.
 *
 * - `Mood: `-prefixed entries (the mood-tag piggybacked onto `symptoms`,
 *   see app/api/cycle/route.ts) are excluded — those aren't symptoms.
 * - A symptom repeated within one cycle's `symptoms` array counts once for
 *   that cycle (dedupe per cycle, not globally).
 * - `totalCycles` is `entries.length` — a cycle with an empty `symptoms`
 *   array still counts in the denominator (it's a cycle where nothing was
 *   logged, which is real signal for "how often does this happen").
 * - Sorted by prevalence (`cycles`) descending; ties broken alphabetically
 *   by symptom name for a deterministic, re-render-stable order.
 */
export function symptomFrequency(entries: { symptoms: string[] }[]): SymptomFrequency[] {
  const totalCycles = entries.length;
  const counts = new Map<string, number>();

  for (const entry of entries) {
    const seen = new Set<string>();
    for (const raw of entry.symptoms) {
      if (raw.startsWith("Mood: ")) continue;
      seen.add(raw);
    }
    for (const symptom of seen) {
      counts.set(symptom, (counts.get(symptom) ?? 0) + 1);
    }
  }

  return Array.from(counts.entries())
    .map(([symptom, cycles]) => ({ symptom, cycles, totalCycles }))
    .sort((a, b) => b.cycles - a.cycles || a.symptom.localeCompare(b.symptom));
}

export interface CycleDay {
  day: number;
}

/**
 * Which cycle a given date falls in, and which day of that cycle it is.
 *
 * Owning cycle = the newest cycle (by `periodStart`) with `periodStart <=
 * date`. Picking the max-periodStart match among all cycles whose
 * periodStart is `<= date` is equivalent to the spec's "newest with
 * periodStart <= date AND (date < newerCycle.periodStart OR none newer)":
 * if some strictly-newer cycle also had `periodStart <= date`, IT would be
 * the max instead, so the max match already guarantees no newer cycle
 * starts on-or-before `date`.
 *
 * `day` is 1-indexed: `day = daysBetween(periodStart, date) + 1`, so `date
 * === periodStart` is day 1.
 *
 * Returns `null` when `date` precedes every cycle's `periodStart` (no
 * owning cycle exists yet — pre-history).
 *
 * UNBOUNDED-DAY SEMANTICS (deliberate, per the design spec): there is no
 * upper bound on `day` for the newest cycle. A date far past the newest
 * cycle's `periodStart` with no yet-newer cycle to hand off to (e.g. the
 * currently open/in-progress cycle, or a stale/abandoned cycle nobody
 * closed out with a new period) still resolves to that cycle, producing a
 * large day number (e.g. day 90). This is CORRECT for an open current
 * cycle — there's nothing else the date could belong to — but it means a
 * date far in the future of stale data reads as a large day count rather
 * than `null`. Callers that want to distinguish "plausible cycle day" from
 * "obviously stale" must do so themselves; this function reports the
 * owning-cycle relationship honestly, not a plausibility judgment.
 */
export function cycleDayOf(
  date: string,
  cycles: { periodStart: string }[]
): CycleDay | null {
  let owner: { periodStart: string } | null = null;
  for (const cycle of cycles) {
    if (cycle.periodStart <= date) {
      if (owner === null || cycle.periodStart > owner.periodStart) {
        owner = cycle;
      }
    }
  }
  if (owner === null) return null;
  return { day: daysBetween(owner.periodStart, date) + 1 };
}

export interface TimingOccurrence {
  label: string;
  dates: string[];
}

export interface TimingPattern {
  label: string;
  dayLo: number;
  dayHi: number;
  count: number;
}

/**
 * For each `{ label, dates }` occurrence, maps its dates to cycle-day
 * numbers via `cycleDayOf` (dropping dates that resolve to `null`, i.e.
 * pre-history), and — for labels with at least `minCount` resolved dates —
 * reports the "usually happens" window as the middle 50% of those cycle
 * days: the 25th-to-75th percentile band, via the NEAREST-RANK method
 * (rank = ceil(p/100 * n), 1-indexed into the ascending-sorted day list;
 * see https://en.wikipedia.org/wiki/Percentile#The_nearest-rank_method).
 *
 * Hand-computed nearest-rank checks (also pinned as tests):
 *   n=3: rank25 = ceil(0.75) = 1, rank75 = ceil(2.25) = 3 → the window
 *        spans the full min..max range at the minimum count — expected,
 *        not a bug: three points can't yet distinguish a "typical" middle
 *        from an outlier.
 *   n=4: rank25 = ceil(1.00) = 1, rank75 = ceil(3.00) = 3 → excludes only
 *        the single largest value.
 *   n=6: rank25 = ceil(1.50) = 2, rank75 = ceil(4.50) = 5 → excludes the
 *        single smallest and single largest values.
 *
 * Labels below `minCount` resolved dates are omitted entirely. Results are
 * sorted by `count` descending; ties broken alphabetically by `label`.
 *
 * `maxDay` (optional, INCLUSIVE cap): drops any computed cycle day
 * exceeding it BEFORE the `minCount` gate — the antidote to cycleDayOf's
 * unbounded-newest-cycle semantics documented above. A stale open cycle
 * turns every later date into a huge day number (day 77, 90, ...);
 * without a cap those outliers would both stretch the percentile window
 * and keep a label above a `minCount` it shouldn't clear. Because they're
 * removed before the gate, neither `count` nor the window ever sees them.
 * Callers rendering "usually days X–Y" should pass roughly 2× the user's
 * median cycle length — generous enough for a genuinely long cycle, tight
 * enough to shed stale-data artifacts. Omit it for raw-signal callers
 * that want the honest unbounded mapping.
 */
export function timingPatterns(
  occurrences: TimingOccurrence[],
  cycles: { periodStart: string }[],
  minCount = 3,
  maxDay?: number
): TimingPattern[] {
  const patterns: TimingPattern[] = [];

  for (const { label, dates } of occurrences) {
    const days = dates
      .map((d) => cycleDayOf(d, cycles))
      .filter((r): r is CycleDay => r !== null)
      .map((r) => r.day)
      .filter((day) => maxDay === undefined || day <= maxDay)
      .sort((a, b) => a - b);

    const count = days.length;
    if (count < minCount) continue;

    const lo = days[nearestRank(25, count) - 1];
    const hi = days[nearestRank(75, count) - 1];
    patterns.push({ label, dayLo: lo, dayHi: hi, count });
  }

  return patterns.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

/** 1-indexed nearest-rank position for percentile `p` (0-100) over `n` values. */
function nearestRank(p: number, n: number): number {
  return Math.ceil((p / 100) * n);
}

/**
 * Earliest date across every entry's `symptomLog` value arrays, or `null`
 * when no entry has any dated symptom yet.
 *
 * Feeds the PATTERNS fold-out's "symptom dates recorded since …" footer —
 * derived from the install's OWN data rather than a hardcoded ship date, so
 * the copy stays honest on any self-host/OSS install regardless of when
 * dated logging started there. YYYY-MM-DD strings compare correctly
 * lexicographically, so a plain `<` scan suffices.
 */
export function earliestSymptomLogDate(
  entries: { symptomLog?: Record<string, string[]> }[]
): string | null {
  let earliest: string | null = null;
  for (const entry of entries) {
    for (const dates of Object.values(entry.symptomLog ?? {})) {
      for (const date of dates) {
        if (earliest === null || date < earliest) earliest = date;
      }
    }
  }
  return earliest;
}
