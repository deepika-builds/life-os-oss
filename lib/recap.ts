// ── Weekly recap engine (Track 1b) ───────────────────────────────────────
//
// Pure aggregation: turns pre-fetched per-domain arrays into one WeekRecap
// for a Monday-start week [start, end]. Zero I/O — the route handler
// (app/api/recap/route.ts) does all reads and hands plain arrays in, which
// keeps this file trivially unit-testable (house style: lib/trends.ts).
//
// Window filtering is THIS module's job (plain lexicographic compares on
// YYYY-MM-DD strings): the route passes raw recent-N reads straight through,
// and pure functions don't get to assume their inputs are pre-trimmed.
//
// Honesty rules (load-bearing, from the design spec): averages are computed
// over days WITH data only — averaging zeros over unlogged days fabricates
// deficits. A domain with no data in the window is `null`, never a zero.

import { calculateCycleStatus } from "./cycle";
import { localDateString } from "./date";
import type { CycleEntry } from "./cycle";
import type { FitnessEntry } from "./fitness";
import type { SkincareEntry } from "./skincare";
import type { WellnessEntry } from "./wellness";
import type {
  DailyNutritionLog,
  NutrientValues,
  WeekRecap,
  WeightEntry,
} from "./types";

export interface WeekRecapInput {
  /** Monday, YYYY-MM-DD. */
  start: string;
  /** Sunday (start + 6), YYYY-MM-DD. */
  end: string;
  /**
   * The caller's "today" (localDateString()). Passed IN so the engine stays
   * pure and deterministic — it is only used to cap cycle evaluation at
   * `min(end, today)` for in-progress weeks.
   */
  today: string;
  meals: DailyNutritionLog[];
  fitness: FitnessEntry[];
  wellness: WellnessEntry[];
  skincare: SkincareEntry[];
  /** Most-recent-first, as getCycleEntries returns them. */
  cycles: CycleEntry[];
  weights: WeightEntry[];
  /** Day targets (same source day-summary uses); null when no profile. */
  targets: NutrientValues | null;
}

/** Noon-anchored date shift, YYYY-MM-DD → YYYY-MM-DD (house DST idiom). */
function shiftDate(date: string, delta: number): string {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + delta);
  return localDateString(d);
}

/** Every date string from `start` to `end`, inclusive. Empty if start > end. */
function enumerateDates(start: string, end: string): string[] {
  const dates: string[] = [];
  let cursor = start;
  // Defensive backstop against a pathological range (the route validates
  // start and derives end = start + 6, so 8 would do; 62 is roomy).
  let guard = 0;
  while (cursor <= end && guard < 62) {
    dates.push(cursor);
    cursor = shiftDate(cursor, 1);
    guard += 1;
  }
  return dates;
}

/** Whole days from `a` to `b` (positive when b is later). Noon-anchored. */
function daysBetween(a: string, b: string): number {
  const ms =
    new Date(`${b}T12:00:00`).getTime() - new Date(`${a}T12:00:00`).getTime();
  return Math.round(ms / (24 * 60 * 60 * 1000));
}

function inWindow<T extends { date: string }>(
  entries: T[],
  start: string,
  end: string
): T[] {
  return entries.filter((e) => e.date >= start && e.date <= end);
}

// ── Per-domain builders ───────────────────────────────────────────────────

function buildFood(
  meals: DailyNutritionLog[],
  targets: NutrientValues | null,
  start: string,
  end: string
): WeekRecap["food"] {
  const windowed = inWindow(meals, start, end);
  const byDay = new Map<string, { kcal: number; protein: number }>();
  for (const m of windowed) {
    const bucket = byDay.get(m.date) ?? { kcal: 0, protein: 0 };
    bucket.kcal += m.nutrients.calories;
    bucket.protein += m.nutrients.protein;
    byDay.set(m.date, bucket);
  }
  const daysLogged = byDay.size;
  if (daysLogged === 0) return null; // 0 days logged → null, not a zero row

  let kcalSum = 0;
  let proteinSum = 0;
  for (const bucket of byDay.values()) {
    kcalSum += bucket.kcal;
    proteinSum += bucket.protein;
  }
  return {
    daysLogged,
    // Averages over LOGGED days only — never divided by 7.
    avgKcal: Math.round(kcalSum / daysLogged),
    avgProtein: Math.round(proteinSum / daysLogged),
    proteinTarget: targets ? targets.protein : null,
  };
}

function buildMove(
  fitness: FitnessEntry[],
  start: string,
  end: string
): WeekRecap["move"] {
  const windowed = inWindow(fitness, start, end);
  if (windowed.length === 0) return null;

  const days = new Set<string>();
  let totalSteps = 0;
  let workouts = 0;
  for (const e of windowed) {
    days.add(e.date);
    totalSteps += e.steps;
    workouts += e.workouts.length;
  }
  return { totalSteps, daysWithData: days.size, workouts };
}

function buildMind(
  wellness: WellnessEntry[],
  start: string,
  end: string
): WeekRecap["mind"] {
  const windowed = inWindow(wellness, start, end);
  // Null ONLY when the window has no wellness entries at all. Entries that
  // exist but carry no mood score keep the domain alive (moodAvg: null,
  // moodCount: 0 → UI says "no mood scores this week").
  if (windowed.length === 0) return null;

  const scores = windowed
    .map((e) => Number(e.moodScore))
    .filter((n) => Number.isFinite(n) && n > 0);
  const moodCount = scores.length;
  const moodAvg =
    moodCount > 0
      ? Math.round((scores.reduce((sum, n) => sum + n, 0) / moodCount) * 10) / 10
      : null;

  const tagCounts = new Map<string, number>();
  for (const e of windowed) {
    for (const tag of e.moodTags) {
      tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
    }
  }
  // Up to 2 most frequent tags; ties broken alphabetically so the output is
  // fully deterministic for equal inputs (house style: buildTrends topFoods).
  const topTags = Array.from(tagCounts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 2)
    .map(([tag]) => tag);

  return { moodAvg, moodCount, topTags };
}

function buildSkin(
  skincare: SkincareEntry[],
  start: string,
  end: string
): WeekRecap["skin"] {
  const windowed = inWindow(skincare, start, end);
  // Null when ZERO entries in the window. Entries with neither AM nor PM
  // done keep the domain non-null but contribute no routine days.
  if (windowed.length === 0) return null;

  const doneDays = new Set<string>();
  for (const e of windowed) {
    if (e.amDone || e.pmDone) doneDays.add(e.date);
  }
  return { routineDays: doneDays.size };
}

function buildWeight(
  weights: WeightEntry[],
  start: string,
  end: string
): WeekRecap["weight"] {
  const windowed = inWindow(weights, start, end).slice().sort((a, b) =>
    a.date.localeCompare(b.date)
  );
  // A delta needs two points — fewer than 2 entries is null, not "±0kg".
  if (windowed.length < 2) return null;

  const first = windowed[0];
  const last = windowed[windowed.length - 1];
  return {
    deltaKg: Math.round((last.weightKg - first.weightKg) * 10) / 10,
    count: windowed.length,
  };
}

function buildCycle(
  cycles: CycleEntry[],
  start: string,
  end: string,
  today: string
): WeekRecap["cycle"] {
  // The week under recap may still be in progress: evaluate at the last day
  // that has actually happened, min(end, today) (lexicographic min is safe
  // on YYYY-MM-DD).
  const evalDate = end <= today ? end : today;

  // Anchor on the cycle in effect AT evalDate — for a past week that may be
  // the previous cycle, not the newest entry (calculateCycleStatus always
  // reads entries[0], so hand it only cycles that had started by then;
  // input order is most-recent-first, which the filter preserves).
  const applicable = cycles.filter(
    (e) => e.periodStart !== "" && e.periodStart <= evalDate
  );
  const status = calculateCycleStatus(applicable);
  if (!status) return null;

  // calculateCycleStatus computes cycleDay/phase against the wall clock; the
  // recap needs them AT evalDate, so re-derive from its deterministic outputs
  // (periodStart + phase table) with the same in-gap/overflow fallbacks.
  const cycleDay = daysBetween(status.periodStart, evalDate) + 1;
  let phaseWord: string = "Luteal";
  let phaseDay = 1;
  for (const phase of status.phases) {
    if (cycleDay >= phase.startDay && cycleDay <= phase.endDay) {
      phaseWord = phase.name;
      phaseDay = cycleDay - phase.startDay + 1;
      break;
    }
  }
  if (cycleDay > status.cycleLength) {
    const luteal = status.phases.find((p) => p.name === "Luteal");
    phaseWord = "Luteal";
    phaseDay = luteal ? cycleDay - luteal.startDay + 1 : 1;
  }

  // Period days: window dates inside logged bleed ranges
  // [periodStart, periodEnd]; an open period (periodEnd null) runs through
  // min(end, today) — never into days that haven't happened yet.
  const periodDaysInWeek = enumerateDates(start, end).filter((date) =>
    cycles.some(
      (e) =>
        e.periodStart !== "" &&
        e.periodStart <= date &&
        date <= (e.periodEnd ?? evalDate)
    )
  ).length;

  return { phaseWord, phaseDay, periodDaysInWeek };
}

// ── Engine ────────────────────────────────────────────────────────────────

/**
 * Build the weekly recap for [start, end] from pre-fetched inputs. Pure and
 * deterministic: same input, same output — `today` is an input field, not a
 * clock read. Entries outside the window are ignored per domain.
 */
export function buildWeekRecap(input: WeekRecapInput): WeekRecap {
  const { start, end, today } = input;
  return {
    start,
    end,
    food: buildFood(input.meals, input.targets, start, end),
    move: buildMove(input.fitness, start, end),
    mind: buildMind(input.wellness, start, end),
    skin: buildSkin(input.skincare, start, end),
    cycle: buildCycle(input.cycles, start, end, today),
    weight: buildWeight(input.weights, start, end),
  };
}
