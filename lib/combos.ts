import type { AnalyzedFood, DailyNutritionLog } from "./types";

/**
 * Freeze a meal group's logged rows into combo item snapshots. Logs store
 * line-item TOTAL nutrients and no serving weight (same constraint as the
 * undo-restore path), so each snapshot is one "serving" of exactly what was
 * logged: quantity 1, servingSize 1, nutrients copied (not referenced).
 */
export function comboFromLogs(logs: DailyNutritionLog[]): AnalyzedFood[] {
  return logs.map((l) => ({
    name: l.name?.trim() || l.mealType,
    quantity: 1,
    portionDescription: "",
    servingSize: 1,
    nutrients: { ...l.nutrients },
    confidence: "high",
  }));
}
