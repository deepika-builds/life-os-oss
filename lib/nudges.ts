import type { DailyNutritionLog } from "@/lib/types";

/** Local hour 0-23 in the user's timezone (caller resolves TZ). */
export interface NudgeInput {
  hour: number;
  /** Today's logged meals (coarse presence signals only). */
  meals: DailyNutritionLog[];
  /** Nudge kinds already sent today (dedupe + max/day). */
  sentToday: string[];
  /** Profile expectedMeals (null → default 3). */
  expectedMeals: number | null;
}

export interface Nudge {
  kind: string;
  title: string;
  body: string;
  url: string;
}

export const MAX_NUDGES_PER_DAY = 2;
/** No nudges before 9am local. */
export const QUIET_BEFORE = 9;
/**
 * ...or at/after 10pm. Window widened to 2h (20-21) so Hobby cron jitter
 * (Vercel Hobby crons are only accurate to ±1h) can't skip the dinner nudge
 * by landing after a 1h-wide window would have closed; nudges still never
 * fire at/after 22:00.
 */
export const QUIET_AFTER = 22;

// Quiet, sentence-case, no exclamation marks, no guilt — day-close philosophy.
const BREAKFAST_NUDGE: Nudge = {
  kind: "breakfast-missing",
  title: "Breakfast not logged",
  body: "Breakfast not logged — say it or snap it",
  url: "/",
};
const LUNCH_NUDGE: Nudge = {
  kind: "lunch-missing",
  title: "Lunch not logged",
  body: "Lunch not logged — say it or snap it",
  url: "/",
};
const DINNER_NUDGE: Nudge = {
  kind: "dinner-missing",
  title: "Dinner not logged",
  body: "Dinner not logged — say it or snap it",
  url: "/",
};

function hasMealType(meals: DailyNutritionLog[], mealType: "Breakfast" | "Lunch" | "Dinner"): boolean {
  return meals.some((meal) => meal.mealType === mealType);
}

/**
 * Pure decision engine for coarse meal-reminder nudges.
 *
 * No Date reads: the caller resolves the current hour in the user's local
 * timezone and passes it in. No side effects, no I/O.
 */
export function decideNudges(input: NudgeInput): Nudge[] {
  const { hour, meals, sentToday, expectedMeals } = input;

  if (hour < QUIET_BEFORE || hour >= QUIET_AFTER) return [];

  const remaining = MAX_NUDGES_PER_DAY - sentToday.length;
  if (remaining <= 0) return [];

  const resolvedExpectedMeals = expectedMeals ?? 3;
  const candidates: Nudge[] = [];

  // Priority order: dinner > lunch > breakfast (the more actionable one wins).
  if (hour >= 20 && !sentToday.includes(DINNER_NUDGE.kind) && !hasMealType(meals, "Dinner")) {
    candidates.push(DINNER_NUDGE);
  }
  if (hour >= 14 && !sentToday.includes(LUNCH_NUDGE.kind) && !hasMealType(meals, "Lunch")) {
    candidates.push(LUNCH_NUDGE);
  }
  if (
    hour >= 11 &&
    resolvedExpectedMeals >= 3 &&
    !sentToday.includes(BREAKFAST_NUDGE.kind) &&
    !hasMealType(meals, "Breakfast")
  ) {
    candidates.push(BREAKFAST_NUDGE);
  }

  return candidates.slice(0, remaining);
}
