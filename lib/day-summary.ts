// ── Day-summary assembler ────────────────────────────────────────────────────
//
// `buildDaySummary` is the PURE core of `GET /api/day-summary`: it takes the
// already-fetched domain data (nutrition logs, fitness, wellness, skincare,
// cycle status) plus the health profile and an `hour` value, and returns the
// one-shot payload the rebuilt Today screen renders. No I/O, no `Date.now()` —
// the route does the fetching and reads the clock, then hands the raw data here
// so every branch (greeting, ticks, voice line, meal grouping) is unit-testable.

import { computeDailyTotals } from "./nutrition";
import { computeDayClose, type DayCloseResult } from "./day-close";
import { MEAL_TYPES, type MealType } from "./meal-time";
import type { DailyNutritionLog, HealthProfile } from "./types";
import type { CycleStatus } from "./cycle";
import type { FitnessEntry } from "./fitness";
import type { WellnessEntry } from "./wellness";
import type { SkincareEntry } from "./skincare";

export interface DaySummaryInput {
  date: string;
  /** Local hour (0–23) for the greeting + time-of-day voice nudges. */
  hour: number;
  meals: DailyNutritionLog[];
  profile: HealthProfile | null;
  fitness: FitnessEntry | null;
  wellness: WellnessEntry | null;
  skincare: SkincareEntry | null;
  cycleStatus: CycleStatus | null;
}

export interface DaySummary {
  date: string;
  greeting: string; // "Good morning" | "Good afternoon" | "Good evening"
  phaseWord: string | null; // e.g. "Luteal 16" for the date-line dot, null if no cycle data
  voiceLine: { text: string; emphasis?: string }; // rotating one-liner (template-based v1)
  cards: {
    food: { kcalLeft: number; mealsIn: number; note: string; tick: boolean };
    move: { steps: number; activeKcal: number; tick: boolean };
    mind: { state: string; support: string; tick: boolean };
    skin: { state: string; support: string; tick: boolean };
  };
  meals: {
    mealType: string;
    totalKcal: number;
    time?: string;
    items: { name: string; kcal: number }[];
  }[];
  /** Raw per-item nutrition log rows (editable; id + nutrients + mealType). */
  logs: DailyNutritionLog[];
  close: DayCloseResult;
}

const MOOD_LABELS: Record<string, string> = {
  "1": "Low",
  "2": "Off",
  "3": "Okay",
  "4": "Good",
  "5": "Great",
};

function greetingForHour(hour: number): string {
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

/**
 * Group the day's nutrition logs by meal type, preserving MEAL_TYPES order, and
 * sum kcal per group. The app stores one row per item, each with a name and its
 * own nutrients — so rows sharing a `mealType` collapse into one meal occasion.
 */
function groupMeals(meals: DailyNutritionLog[]): DaySummary["meals"] {
  const byType = new Map<MealType, DailyNutritionLog[]>();
  for (const m of meals) {
    const list = byType.get(m.mealType) ?? [];
    list.push(m);
    byType.set(m.mealType, list);
  }
  const groups: DaySummary["meals"] = [];
  for (const type of MEAL_TYPES) {
    const rows = byType.get(type);
    if (!rows || rows.length === 0) continue;
    groups.push({
      mealType: type,
      totalKcal: Math.round(rows.reduce((sum, r) => sum + (r.nutrients.calories ?? 0), 0)),
      items: rows.map((r) => ({
        name: r.name?.trim() || type,
        kcal: Math.round(r.nutrients.calories ?? 0),
      })),
    });
  }
  return groups;
}

/**
 * Deterministic voice-line rotation: the first rule that "fires" for the data
 * wins. Pure — hour and the derived values are passed in, no clock read here.
 */
function buildVoiceLine(args: {
  hour: number;
  proteinConsumed: number;
  proteinTarget: number;
  steps: number;
  stepGoal: number;
  close: DayCloseResult;
  phaseWord: string | null;
}): DaySummary["voiceLine"] {
  const { hour, proteinConsumed, proteinTarget, steps, stepGoal, close, phaseWord } = args;

  // (1) Protein trailing — consumed protein below 60% of target.
  if (proteinTarget > 0 && proteinConsumed < proteinTarget * 0.6) {
    return {
      text: "Protein's trailing — paneer at dinner closes the gap.",
      emphasis: "paneer at dinner",
    };
  }

  // (2) Steps behind pace — well under half the goal, and it's mid-afternoon+.
  if (stepGoal > 0 && steps < stepGoal * 0.5 && hour >= 14) {
    return {
      text: "Steps are behind pace — a short walk tonight brings you level.",
      emphasis: "a short walk tonight",
    };
  }

  // (3) Day nearly closed — 3 of 4 ticks in.
  const ticksIn = [close.food, close.move, close.mind, close.skin].filter(Boolean).length;
  if (ticksIn === 3 && !close.closed) {
    return {
      text: "One thing left to close the day — you're nearly there.",
      emphasis: "close the day",
    };
  }

  // (4) Fallback — phase-aware if we have a cycle word, else a quiet generic.
  if (phaseWord) {
    return {
      text: `${phaseWord} — steady wins today. Keep it gentle and consistent.`,
      emphasis: phaseWord,
    };
  }
  return { text: "A fresh day — one small win at a time." };
}

export function buildDaySummary(input: DaySummaryInput): DaySummary {
  const { date, hour, meals, profile, fitness, wellness, skincare, cycleStatus } = input;

  // ── Nutrition (shared with /api/nutrition/today) ──────────────────────────
  const totals = computeDailyTotals(date, meals, profile);
  const kcalTarget = totals.targets.calories;
  const kcalConsumed = totals.nutrients.calories;
  const proteinTarget = totals.targets.protein;
  const proteinConsumed = totals.nutrients.protein;

  const mealGroups = groupMeals(meals);
  const mealsIn = mealGroups.length; // distinct meal occasions
  const expectedMeals = profile?.expectedMeals ?? 3;

  // ── Fitness ───────────────────────────────────────────────────────────────
  const steps = fitness?.steps ?? 0;
  const stepGoal = profile?.stepGoal || 10_000;
  const activeKcal = Math.round(fitness?.activeCalories ?? 0);
  const hasWorkout = (fitness?.workouts?.length ?? 0) > 0;
  const moveRingPercent = fitness?.moveRingPercent ?? 0;

  // ── Wellness ──────────────────────────────────────────────────────────────
  const moodScore = wellness?.moodScore ?? "";
  const moodSet = moodScore !== "";
  const journaled = !!wellness?.journalEntry?.trim();
  const windDownDone = !!wellness?.meditationDone;

  // ── Skincare ──────────────────────────────────────────────────────────────
  const amDone = !!skincare?.amDone;
  const pmDone = !!skincare?.pmDone;

  // ── Day close ─────────────────────────────────────────────────────────────
  const close = computeDayClose({
    mealCount: mealsIn,
    expectedMeals,
    steps,
    stepGoal,
    hasWorkout,
    moveRingPercent,
    moodSet,
    journaled,
    windDownDone,
    pmRoutineDone: pmDone,
  });

  // ── Cards ─────────────────────────────────────────────────────────────────
  const kcalLeft = Math.max(0, Math.round(kcalTarget - kcalConsumed));
  const kcalOver = kcalTarget > 0 ? Math.round(kcalConsumed - kcalTarget) : 0;
  const proteinLow = mealsIn > 0 && proteinTarget > 0 && proteinConsumed < proteinTarget * 0.6;
  const foodNote =
    kcalOver > 0
      ? `${kcalOver} kcal over target`
      : proteinLow
        ? `Protein ${Math.round(proteinConsumed)} of ${Math.round(proteinTarget)}g`
        : mealsIn === 0
          ? "Nothing logged yet"
          : `${mealsIn} of ${expectedMeals} meals in`;

  const moodLabel = moodSet ? MOOD_LABELS[moodScore] ?? "Logged" : "—";
  const mindState = moodLabel;
  const mindSupport = close.mind
    ? "Checked in today"
    : "How's your head today?";

  const skinState = pmDone ? "PM" : amDone ? "AM" : "—";
  const skinSupport = pmDone
    ? "Routine done"
    : amDone
      ? "PM routine still open"
      : "Nothing logged yet";

  const phaseWord = cycleStatus ? `${cycleStatus.currentPhase} ${cycleStatus.cycleDay}` : null;

  const voiceLine = buildVoiceLine({
    hour,
    proteinConsumed,
    proteinTarget,
    steps,
    stepGoal,
    close,
    phaseWord,
  });

  return {
    date,
    greeting: greetingForHour(hour),
    phaseWord,
    voiceLine,
    cards: {
      food: { kcalLeft, mealsIn, note: foodNote, tick: close.food },
      move: { steps, activeKcal, tick: close.move },
      mind: { state: mindState, support: mindSupport, tick: close.mind },
      skin: { state: skinState, support: skinSupport, tick: close.skin },
    },
    meals: mealGroups,
    logs: meals,
    close,
  };
}
