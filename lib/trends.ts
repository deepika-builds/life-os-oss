// ── Nutrition trends (Phase C, Task 5) ──────────────────────────────────────
//
// Pure aggregation: turns a flat list of logged meals into a chart-ready,
// zero-filled per-day series plus summary stats. No storage/Notion/Supabase
// imports here — the route handler (app/api/nutrition/trends/route.ts) does
// the I/O and hands this function plain `DailyNutritionLog[]`, which keeps
// this file trivially unit-testable and reusable anywhere (UI, scripts,
// future exports).
//
// This is a DELIBERATE parallel implementation to
// app/api/voice/food-patterns/route.ts, not a shared extraction: that route's
// output is prompt-facing (built for the voice agent's tool-calling context —
// `eaten_n_times`, `usual_meal_type`, etc.) while this one is UI-facing
// (a zero-filled per-day series a chart can plot directly). They both
// aggregate "meals over a date range" and surface top foods, but the shapes
// diverge enough that a shared abstraction would just be an awkward
// least-common-denominator. Keeping them separate is simpler than that.

import { normalizeFoodName } from "./library-match";
import { localDateString } from "./date";
import type { DailyNutritionLog } from "./types";

export interface TrendsPayload {
  /** One entry per day in [start, end] inclusive, zero-filled for unlogged days. */
  days: { date: string; kcal: number; protein: number }[];
  /** Average kcal/protein over LOGGED days only (not diluted by zero days). */
  avg: { kcal: number; protein: number };
  /** Top 8 foods by log count, grouped by normalized name. */
  topFoods: { name: string; count: number; avgKcal: number }[];
  loggedDays: number;
  totalDays: number;
}

/**
 * Shift a `YYYY-MM-DD` date string by ±n days. Noon-anchored (like the
 * `shiftDate` helper in app/page.tsx) so a DST transition in the formatting
 * timezone can never roll the date backward or forward by one — the anchor
 * sits far enough from midnight that the ±1hr DST jump never crosses a day
 * boundary before `localDateString` re-derives the date string.
 */
function shiftDate(date: string, delta: number): string {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + delta);
  return localDateString(d);
}

/** Every date string from `start` to `end`, inclusive. Empty if start > end. */
function enumerateDates(start: string, end: string): string[] {
  const dates: string[] = [];
  let cursor = start;
  // Guard against a pathological/huge range turning this into a runaway loop
  // (e.g. a malformed `end` far in the future) — the route clamps `days` to
  // 90, so this is only a defensive backstop, not a real limit in practice.
  let guard = 0;
  while (cursor <= end && guard < 3660) {
    dates.push(cursor);
    cursor = shiftDate(cursor, 1);
    guard += 1;
  }
  return dates;
}

/**
 * Build the trends payload for the given meals within [start, end].
 * Meals outside that range (shouldn't happen when callers pass the same
 * range to `storage.getNutritionRange`, but pure functions don't get to
 * assume their inputs) are ignored rather than silently expanding the range.
 */
export function buildTrends(
  meals: DailyNutritionLog[],
  start: string,
  end: string
): TrendsPayload {
  const dateList = enumerateDates(start, end);
  const totals = new Map<string, { kcal: number; protein: number }>();
  for (const date of dateList) totals.set(date, { kcal: 0, protein: 0 });

  const loggedDayDates = new Set<string>();
  const foodStats = new Map<string, { name: string; count: number; kcalSum: number }>();

  for (const meal of meals) {
    const bucket = totals.get(meal.date);
    if (!bucket) continue; // outside the requested range — ignore defensively
    bucket.kcal += meal.nutrients.calories;
    bucket.protein += meal.nutrients.protein;
    loggedDayDates.add(meal.date);

    const rawName = meal.name?.trim() || "(unnamed)";
    // Group by normalized name. Note normalizeFoodName strips parenthesized
    // text, so "(unnamed)" itself normalizes to "" — that's fine, it just
    // means all unnamed meals bucket together under the empty key, same as
    // any other shared name would. Don't skip empty keys; skipping would
    // silently drop unnamed meals from the list instead of grouping them.
    const key = normalizeFoodName(rawName);
    const existing = foodStats.get(key);
    if (existing) {
      existing.count += 1;
      existing.kcalSum += meal.nutrients.calories;
    } else {
      foodStats.set(key, { name: rawName, count: 1, kcalSum: meal.nutrients.calories });
    }
  }

  const days = dateList.map((date) => {
    const bucket = totals.get(date)!;
    return { date, kcal: Math.round(bucket.kcal), protein: Math.round(bucket.protein) };
  });

  const loggedDays = loggedDayDates.size;
  let kcalSum = 0;
  let proteinSum = 0;
  for (const date of loggedDayDates) {
    const bucket = totals.get(date)!;
    kcalSum += bucket.kcal;
    proteinSum += bucket.protein;
  }
  const avg = {
    kcal: loggedDays > 0 ? Math.round(kcalSum / loggedDays) : 0,
    protein: loggedDays > 0 ? Math.round(proteinSum / loggedDays) : 0,
  };

  // Top 8 by log count, descending; ties broken by higher avgKcal, then name
  // (alphabetical) so the ordering is fully deterministic for equal inputs.
  const topFoods = Array.from(foodStats.values())
    .map((f) => ({ name: f.name, count: f.count, avgKcal: Math.round(f.kcalSum / f.count) }))
    .sort((a, b) => b.count - a.count || b.avgKcal - a.avgKcal || a.name.localeCompare(b.name))
    .slice(0, 8);

  return { days, avg, topFoods, loggedDays, totalDays: dateList.length };
}
