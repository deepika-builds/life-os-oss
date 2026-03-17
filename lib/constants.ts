import type { NutrientValues } from "./types";
export const NUTRIENT_KEYS = [
  "calories", "protein", "carbs", "fat", "fiber", "sugar", "saturatedFat",
  "iron", "zinc", "magnesium", "calcium", "b12", "vitaminD", "folate", "potassium", "sodium",
] as const;
export const NUTRIENT_UNITS: Record<string, string> = {
  calories: "kcal", protein: "g", carbs: "g", fat: "g", fiber: "g", sugar: "g", saturatedFat: "g",
  iron: "mg", zinc: "mg", magnesium: "mg", calcium: "mg",
  b12: "mcg", vitaminD: "IU", folate: "mcg", potassium: "mg", sodium: "mg",
};
export const NUTRIENT_LABELS: Record<string, string> = {
  calories: "Calories", protein: "Protein", carbs: "Carbs", fat: "Fat",
  fiber: "Fiber", sugar: "Sugar", saturatedFat: "Sat. Fat",
  iron: "Iron", zinc: "Zinc", magnesium: "Magnesium", calcium: "Calcium",
  b12: "Vitamin B12", vitaminD: "Vitamin D", folate: "Folate",
  potassium: "Potassium", sodium: "Sodium",
};
export function emptyNutrients(): NutrientValues {
  return Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, 0])) as unknown as NutrientValues;
}
