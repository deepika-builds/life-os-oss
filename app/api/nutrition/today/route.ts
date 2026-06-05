import { NextRequest, NextResponse } from "next/server";
import { getRequestStorage } from "@/lib/storage/request";
import { dailyTotals, remainingNutrients } from "@/lib/nutrition";
import type { NutrientValues, DailyTotals } from "@/lib/types";
import { localDateString } from "@/lib/date";

function defaultTargets(): NutrientValues {
  return {
    calories: 1800, protein: 90, carbs: 200, fat: 50, fiber: 25,
    sugar: 30, saturatedFat: 13, iron: 18, zinc: 8, magnesium: 310,
    calcium: 1000, b12: 2.4, vitaminD: 600, folate: 400,
    potassium: 2600, sodium: 2300,
  };
}

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const date = searchParams.get("date") ?? localDateString();
    const storage = await getRequestStorage();
    const [meals, profile] = await Promise.all([
      storage.getTodayNutrition(date), storage.getHealthProfile(),
    ]);
    const consumed = dailyTotals(meals);
    const targets = defaultTargets();
    if (profile) {
      targets.calories = profile.calorieTarget || targets.calories;
      targets.protein = profile.proteinTarget || targets.protein;
      targets.saturatedFat = profile.satFatLimit || targets.saturatedFat;
    }
    const remaining = remainingNutrients(targets, consumed);
    const result: DailyTotals = { date, nutrients: consumed, meals, targets, remaining };
    return NextResponse.json(result);
  } catch (error) {
    console.error("Today nutrition error:", error);
    return NextResponse.json({ error: "Failed to fetch today's nutrition" }, { status: 500 });
  }
}
