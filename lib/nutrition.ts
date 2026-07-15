import type { NutrientValues, DailyNutritionLog, DailyTotals, HealthProfile } from "./types";
import { NUTRIENT_KEYS } from "./constants";

export function multiplyNutrients(nutrients: NutrientValues, quantity: number): NutrientValues {
  const result = {} as any;
  for (const key of NUTRIENT_KEYS) {
    result[key] = Math.round(nutrients[key] * quantity * 10) / 10;
  }
  return result as NutrientValues;
}

export function sumNutrients(items: NutrientValues[]): NutrientValues {
  const result = {} as any;
  for (const key of NUTRIENT_KEYS) {
    result[key] = Math.round(items.reduce((sum, item) => sum + (item[key] ?? 0), 0) * 10) / 10;
  }
  return result as NutrientValues;
}

export function dailyTotals(meals: DailyNutritionLog[]): NutrientValues {
  return sumNutrients(meals.map((m) => m.nutrients));
}

export function remainingNutrients(target: NutrientValues, consumed: NutrientValues): NutrientValues {
  const result = {} as any;
  for (const key of NUTRIENT_KEYS) {
    result[key] = Math.round((target[key] - consumed[key]) * 10) / 10;
  }
  return result as NutrientValues;
}

/**
 * The nutrient targets used when a health profile hasn't overridden them. These
 * are the single source of truth for the fallback day targets — both
 * `/api/nutrition/today` and `/api/day-summary` derive their targets from here.
 */
export function defaultTargets(): NutrientValues {
  return {
    calories: 1800, protein: 90, carbs: 200, fat: 50, fiber: 25,
    sugar: 30, saturatedFat: 13, iron: 18, zinc: 8, magnesium: 310,
    calcium: 1000, b12: 2.4, vitaminD: 600, folate: 400,
    potassium: 2600, sodium: 2300,
  };
}

/**
 * Assemble a full {@link DailyTotals} for a date from the day's meals plus the
 * (optional) health profile. Targets start from {@link defaultTargets} and are
 * overridden by any positive profile targets (calorie / protein / sat-fat).
 * Pure — callers fetch `meals` and `profile` via the storage adapter and pass
 * them in. Shared by `/api/nutrition/today` and the day-summary assembler so the
 * two never diverge.
 */
export function computeDailyTotals(
  date: string,
  meals: DailyNutritionLog[],
  profile: HealthProfile | null
): DailyTotals {
  const nutrients = dailyTotals(meals);
  const targets = defaultTargets();
  if (profile) {
    targets.calories = profile.calorieTarget || targets.calories;
    targets.protein = profile.proteinTarget || targets.protein;
    targets.saturatedFat = profile.satFatLimit || targets.saturatedFat;
  }
  const remaining = remainingNutrients(targets, nutrients);
  return { date, nutrients, meals, targets, remaining };
}

/** Scale every nutrient by a factor (mirrors the legacy page's edit math). */
export function scaleNutrients(nutrients: NutrientValues, factor: number): NutrientValues {
  const out = {} as Record<string, number>;
  const src = nutrients as unknown as Record<string, number>;
  for (const key of NUTRIENT_KEYS) {
    out[key] = Math.round((src[key] ?? 0) * factor * 10) / 10;
  }
  return out as unknown as NutrientValues;
}

export function macroPercentages(nutrients: NutrientValues): { protein: number; carbs: number; fat: number } {
  const proteinCal = nutrients.protein * 4;
  const carbsCal = nutrients.carbs * 4;
  const fatCal = nutrients.fat * 9;
  const total = proteinCal + carbsCal + fatCal;
  if (total === 0) return { protein: 0, carbs: 0, fat: 0 };
  return {
    protein: Math.round((proteinCal / total) * 100),
    carbs: Math.round((carbsCal / total) * 100),
    fat: Math.round((fatCal / total) * 100),
  };
}
