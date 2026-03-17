import type { NutrientValues, DailyNutritionLog } from "./types";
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
