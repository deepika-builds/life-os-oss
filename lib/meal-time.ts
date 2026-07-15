import type { DailyNutritionLog } from "./types";

export type MealType = DailyNutritionLog["mealType"];

export const MEAL_TYPES: MealType[] = [
  "Breakfast", "Mid Morning Snack", "Lunch", "Dinner", "Evening Snack", "Snack", "Supplement",
];

/**
 * Auto-selects a meal type based on the hour of day.
 *
 * Intentional deviation from the legacy log-food page (which maps hour < 10 →
 * Breakfast unconditionally): that page would classify 2am as Breakfast. Here we
 * require hour >= 5 so early-morning hours (0–4) correctly land on "Snack"
 * (midnight snack). All other boundaries match the page's historical behavior:
 *   5–9  → Breakfast
 *   10–11 → Mid Morning Snack
 *   12–13 → Lunch
 *   14–16 → Evening Snack
 *   17–19 → Dinner
 *   else  → Snack
 */
export function mealTypeForHour(hour: number): MealType {
  if (hour >= 5 && hour < 10) return "Breakfast";
  if (hour >= 10 && hour < 12) return "Mid Morning Snack";
  if (hour >= 12 && hour < 14) return "Lunch";
  if (hour >= 14 && hour < 17) return "Evening Snack";
  if (hour >= 17 && hour < 20) return "Dinner";
  return "Snack";
}
