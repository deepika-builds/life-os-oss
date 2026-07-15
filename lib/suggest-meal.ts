// Pure meal-suggestion scoring, extracted from app/api/voice/suggest-meal —
// the voice agent's meal-ranker. This module owns: meal-share target math,
// per-food scoring (calorie fit + protein + cycle-phase bonus), the pairing
// walk, and a dead-zone fallback for when the target is unrealistically low.
//
// Kept OUT of this module (stays in the voice route, which is the only
// caller today): request parsing, storage reads, isFoodAllowed dietary
// filtering (needs the per-user profile), sanitizeForPrompt, and the voice
// JSON response formatting. A future Phase C UI route can call
// `suggestOptions` directly for the same ranked/paired suggestions without
// pulling in any of that.
//
// The voice route's weekday/weekend "vibe" bias and cuisine-preference nudge
// are part of the ranking here too — they were in the pre-extraction route's
// combined score, and voice ordering must not change across the extraction:
// frequency scoring reads `FoodItem.frequency` off the library items
// directly, and the cuisine boost is keyed off the optional
// `preferredCuisines` input (absent/empty → no bonus — what a caller without
// wired-up profile prefs should pass).

import type { FoodItem, NutrientValues } from "@/lib/types";

export interface SuggestInput {
  mealType: "Breakfast" | "Lunch" | "Dinner" | "Snack";
  library: FoodItem[]; // pre-filtered by isFoodAllowed upstream
  remaining: NutrientValues; // remaining day targets
  phase: string | null; // cycle phase word or null
  preferredCuisines?: string[]; // ordered, most-preferred first; omit for neutral ranking
}

export interface SuggestOption {
  items: FoodItem[];
  combinedCalories: number;
  score: number;
  reason: string;
}

// Meal-type → typical share of remaining day's calories.
const MEAL_SHARE: Record<string, number> = {
  Breakfast: 0.3,
  Lunch: 0.35,
  Dinner: 0.35,
  Snack: 0.15,
};

// Below this many single-item options are asked for, dead-zone fallback also
// returns this many lightest items (see DEFAULT_LIMIT usage below).
const DEFAULT_LIMIT = 3;

/** Meal-share target for THIS meal, derived from remaining day targets. */
export function computeMealTarget(
  mealType: SuggestInput["mealType"],
  remaining: NutrientValues
): { targetCal: number; targetProtein: number } {
  const share = MEAL_SHARE[mealType] ?? 0.3;
  const targetCal = Math.max(150, Math.round(remaining.calories * share));
  const targetProtein = Math.max(10, Math.round(remaining.protein * share));
  return { targetCal, targetProtein };
}

// True if it's currently Friday evening / Sat / Sun in the user's locale.
// Exported so the voice route can share it for its mode/guidance text —
// scoring and prose must agree on which "vibe" is in effect.
export function isWeekendVibe(): boolean {
  const d = new Date();
  return d.getDay() === 0 || d.getDay() === 6 || (d.getDay() === 5 && d.getHours() >= 18);
}

function frequencyScore(food: FoodItem, weekend: boolean): number {
  // Weekday: stick to staples (predictable, on-plan)
  // Weekend: bias toward novelty / Occasional foods
  if (food.frequency === "Daily Staple") return weekend ? -0.6 : 0.3;
  if (food.frequency === "Regular") return weekend ? 0.2 : 0.1;
  if (food.frequency === "Occasional") return weekend ? 0.7 : -0.1;
  return 0;
}

// Soft cuisine preference boost: earlier in the list → bigger bonus.
function cuisineRank(food: FoodItem, preferredCuisines: string[]): number {
  const idx = preferredCuisines.indexOf(food.cuisine);
  return idx === -1 ? 0 : (preferredCuisines.length - idx) * 0.4;
}

function scoreFood(
  food: FoodItem,
  targetCal: number,
  targetProtein: number,
  phase: string | null
): number {
  const cal = food.nutrients.calories;
  const protein = food.nutrients.protein;
  if (cal <= 0) return -Infinity;

  // Distance from target calories (penalize being way off)
  const calDelta = Math.abs(cal - targetCal) / Math.max(targetCal, 1);
  let score = -calDelta;

  // Bonus for hitting protein
  if (targetProtein > 0) {
    const proteinRatio = protein / targetProtein;
    score += Math.min(proteinRatio, 1.2) * 0.5;
  }

  // Phase-aware bonus
  if (phase === "Luteal") {
    // Warm, magnesium-rich, complex carbs
    if (food.nutrients.magnesium > 80 || food.nutrients.fiber > 5) score += 0.3;
  }
  if (phase === "Menstrual") {
    // Iron-rich
    if (food.nutrients.iron > 3) score += 0.4;
  }
  if (phase === "Follicular" || phase === "Ovulation") {
    // Lighter, higher protein
    if (protein > 15 && cal < targetCal * 1.1) score += 0.3;
  }

  return score;
}

function reasonForSingle(food: FoodItem, phase: string | null, targetCal: number): string {
  if (phase === "Menstrual" && food.nutrients.iron > 3) return "iron-rich for menstrual phase";
  if (phase === "Luteal" && (food.nutrients.magnesium > 80 || food.nutrients.fiber > 5)) {
    return "magnesium-rich for luteal phase";
  }
  if (
    (phase === "Follicular" || phase === "Ovulation") &&
    food.nutrients.protein > 15 &&
    food.nutrients.calories < targetCal * 1.1
  ) {
    return "light, high-protein pick for this phase";
  }
  return `about right for this meal — ~${targetCal} kcal`;
}

function reasonForPair(targetCal: number): string {
  return `together about right for this meal — ~${targetCal} kcal`;
}

function candidatesForMealType(library: FoodItem[], mealType: SuggestInput["mealType"]): FoodItem[] {
  return library.filter((f) => {
    if (mealType === "Snack") return f.category === "Snack" || f.category === "Beverage";
    return f.category === mealType;
  });
}

/**
 * Rank single items and complementary pairs against the meal-share target,
 * with a cycle-phase-aware bonus.
 *
 * Dead-zone fallback (audit obs #234, 2026-05-09): when the meal-share
 * target is below the calorie count of the lightest allowed item — e.g. late
 * in the day when very little of the daily budget remains — the normal
 * scoring walk has nothing sensible to rank against and the pairing walk
 * finds no viable complements. Rather than returning [], fall back to the N
 * lightest allowed items so the caller always has something to suggest.
 */
export function suggestOptions(input: SuggestInput, limit = DEFAULT_LIMIT): SuggestOption[] {
  const { mealType, library, remaining, phase } = input;
  const preferredCuisines = input.preferredCuisines ?? [];

  const candidates = candidatesForMealType(library, mealType);
  if (candidates.length === 0) return [];

  const { targetCal, targetProtein } = computeMealTarget(mealType, remaining);
  const weekend = isWeekendVibe();

  // Combined score, identical to the pre-extraction voice route: calorie/
  // protein/phase fit + soft cuisine-preference boost + weekday-staples vs.
  // weekend-novelty frequency bias.
  const totalScore = (food: FoodItem): number =>
    scoreFood(food, targetCal, targetProtein, phase) +
    cuisineRank(food, preferredCuisines) +
    frequencyScore(food, weekend);

  const lightestCalories = Math.min(...candidates.map((f) => f.nutrients.calories));
  if (targetCal < lightestCalories) {
    return candidates
      .slice()
      .sort((a, b) => a.nutrients.calories - b.nutrients.calories)
      .slice(0, limit)
      .map((food) => ({
        items: [food],
        combinedCalories: Math.round(food.nutrients.calories),
        score: totalScore(food),
        reason: "lightest options — you're nearly at your target",
      }));
  }

  const ranked = candidates
    .map((food) => ({ food, score: totalScore(food) }))
    .sort((a, b) => b.score - a.score);

  const singles: SuggestOption[] = ranked.slice(0, limit).map(({ food, score }) => ({
    items: [food],
    combinedCalories: Math.round(food.nutrients.calories),
    score,
    reason: reasonForSingle(food, phase, targetCal),
  }));

  // Pair combinations — for each top single, find a complement that fills the gap
  const pairs: SuggestOption[] = [];
  const topForPairs = ranked.slice(0, 5);
  const seenPairs = new Set<string>();
  for (const a of topForPairs) {
    const aGap = targetCal - a.food.nutrients.calories;
    if (aGap < 80) continue; // already close enough alone

    let bestB: { food: FoodItem; combinedCal: number } | null = null;
    let bestDelta = Infinity;
    for (const b of candidates) {
      if (b.id === a.food.id) continue;
      const combined = a.food.nutrients.calories + b.nutrients.calories;
      const delta = Math.abs(combined - targetCal);
      if (delta < bestDelta && combined <= targetCal * 1.25) {
        bestDelta = delta;
        bestB = { food: b, combinedCal: combined };
      }
    }

    if (bestB && bestDelta < targetCal * 0.2) {
      const key = [a.food.id, bestB.food.id].sort().join("|");
      if (!seenPairs.has(key)) {
        seenPairs.add(key);
        pairs.push({
          items: [a.food, bestB.food],
          combinedCalories: Math.round(bestB.combinedCal),
          score: a.score,
          reason: reasonForPair(targetCal),
        });
      }
    }
    if (pairs.length >= 2) break;
  }

  return [...singles, ...pairs];
}
