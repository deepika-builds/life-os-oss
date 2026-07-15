import { NextRequest, NextResponse } from "next/server";
import { localDateString } from "@/lib/date";
import { getRequestStorage } from "@/lib/storage/request";
import { calculateCycleStatus } from "@/lib/cycle";
import { dailyTotals, defaultTargets, remainingNutrients } from "@/lib/nutrition";
import { deriveUserPrefs, isFoodAllowed } from "@/lib/user-profile";
import { suggestOptions } from "@/lib/suggest-meal";
import { suggestQuerySchema } from "@/lib/schemas/nutrition";
import { safeMessage } from "@/lib/error-response";
import type { AnalyzedFood, FoodItem } from "@/lib/types";

// GET /api/nutrition/suggest?mealType=Lunch&date=YYYY-MM-DD
//
// Phase C UI counterpart to app/api/voice/suggest-meal — same storage
// assembly (library filtered by isFoodAllowed, remaining targets, cycle
// phase) and the same lib/suggest-meal.ts scorer, but returns UI-shaped JSON
// instead of a voice-prompt payload:
//   - items are full-nutrient AnalyzedFood (matchedFoodId + source:
//     "library"), directly loggable via the LogSheet's existing instantLog.
//   - NO sanitizeForPrompt — nothing here reaches a model.
//   - preferredCuisines is intentionally omitted from the suggestOptions
//     call (neutral cuisine ranking for the UI surface, per Task 1) — the
//     voice route keeps the cuisine-boosted ranking.
function toAnalyzedFood(food: FoodItem): AnalyzedFood {
  return {
    name: food.name,
    quantity: 1,
    portionDescription: food.customPortion,
    servingSize: food.servingSize,
    nutrients: food.nutrients,
    confidence: "high",
    matchedFoodId: food.id,
    source: "library",
  };
}

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const parsed = suggestQuerySchema.safeParse({
    mealType: searchParams.get("mealType") ?? undefined,
    date: searchParams.get("date") ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
  const { mealType } = parsed.data;
  const date = parsed.data.date ?? localDateString();

  try {
    const storage = await getRequestStorage();
    const [meals, profile, foods, cycleEntries] = await Promise.all([
      storage.getTodayNutrition(date),
      storage.getHealthProfile(),
      storage.getFoodLibrary(),
      storage.getCycleEntries(10),
    ]);

    const prefs = deriveUserPrefs(profile);
    const consumed = dailyTotals(meals);
    const targets = defaultTargets();
    if (profile) {
      targets.calories = profile.calorieTarget || targets.calories;
      targets.protein = profile.proteinTarget || targets.protein;
    }
    const remaining = remainingNutrients(targets, consumed);

    const cycleStatus = calculateCycleStatus(cycleEntries);
    const phase = cycleStatus?.currentPhase ?? null;

    const allowed = foods.filter((f) => isFoodAllowed(f.name, prefs));

    // suggestOptions' limit caps the SINGLES; it can still append up to 2
    // complementary pairs (up to 5 total — fine for the voice route, which
    // splits singles/pairs into separate prompt sections). This UI surface is
    // one flat list capped at 3 rows, so enforce the contract here at the
    // boundary and keep the sheet dumb. Singles come first in ranking order,
    // so the slice keeps the best-scored options.
    const options = suggestOptions({ mealType, library: allowed, remaining, phase }, 3).slice(0, 3);

    return NextResponse.json({
      phase,
      options: options.map((o) => ({
        items: o.items.map(toAnalyzedFood),
        combinedCalories: o.combinedCalories,
        reason: o.reason,
      })),
    });
  } catch (error) {
    console.error("Suggest meal (UI) error:", error);
    return NextResponse.json(
      { error: safeMessage(error, "Failed to suggest meal") },
      { status: 500 }
    );
  }
}
