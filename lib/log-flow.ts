import type { AnalyzedFood, LogMealRequest, NutrientValues } from "./types";
import type { ParsedFoodItem } from "./parse-food-text";
import type { MealType } from "./meal-time";

type LogItem = LogMealRequest["items"][number];

export function analyzedToLogItem(food: AnalyzedFood, saveToLibrary: boolean): LogItem {
  return {
    foodItemId: food.matchedFoodId,
    name: food.name,
    quantity: food.quantity,
    portionDescription: food.portionDescription,
    servingSize: food.servingSize,
    nutrients: food.nutrients,
    saveToLibrary,
  };
}

export function buildLogRequest(
  date: string,
  mealType: MealType,
  inputMethod: LogMealRequest["inputMethod"],
  items: AnalyzedFood[],
  saveFlags: boolean[]
): LogMealRequest {
  return {
    date,
    mealType,
    inputMethod,
    items: items.map((f, i) => analyzedToLogItem(f, saveFlags[i] ?? false)),
  };
}

/**
 * Resolves the effective meal type for an instant-log call: an explicit
 * per-call override (e.g. LOG AGAIN copying a past group's own meal type)
 * wins over the sheet's currently-selected meal chip (`ctxMealType`).
 * Every `ctx.mealType` read in hooks/use-instant-log.ts — the request body,
 * the optimistic `meal-logging` event detail, and the offline-queue replay
 * meta — must route through this so the override applies uniformly; a
 * partial override (e.g. request body correct but optimistic row still
 * shows the old chip) is a new mislabeling bug, not a fix.
 */
export function resolveMealType(
  ctxMealType: MealType,
  overrides?: { mealType?: MealType }
): MealType {
  return overrides?.mealType ?? ctxMealType;
}

const scale = (n: NutrientValues, by: number): NutrientValues =>
  Object.fromEntries(Object.entries(n).map(([k, v]) => [k, Math.round(v * by * 10) / 10])) as unknown as NutrientValues;

/**
 * Splits parsed utterance items into instant-loggable matches (library/index hits,
 * scaled by qty per the app's line-item-total convention) and unmatched leftovers
 * (which go to the review card / estimate path).
 */
export function partitionParsed(
  parsed: ParsedFoodItem[],
  matchesByQuery: Map<string, AnalyzedFood[]>
): { matched: AnalyzedFood[]; unmatched: ParsedFoodItem[] } {
  const matched: AnalyzedFood[] = [];
  const unmatched: ParsedFoodItem[] = [];
  for (const p of parsed) {
    const top = (matchesByQuery.get(p.food) ?? []).find(
      (m) => m.source === "library" || m.source === "index"
    );
    if (!top) {
      unmatched.push(p);
      continue;
    }
    matched.push({
      ...top,
      quantity: top.quantity * p.qty,
      servingSize: Math.round(top.servingSize * p.qty),
      nutrients: scale(top.nutrients, p.qty),
    });
  }
  return { matched, unmatched };
}

/** Toast copy for an instant log. */
export function undoSummary(items: AnalyzedFood[]): { title: string; sub: string } {
  const kcal = Math.round(items.reduce((s, i) => s + i.nutrients.calories, 0));
  const protein = Math.round(items.reduce((s, i) => s + i.nutrients.protein, 0));
  return {
    title: items.length === 1 ? `${items[0].name} logged` : `${items.length} items logged`,
    sub: `${kcal} kcal · ${protein}g protein`,
  };
}
