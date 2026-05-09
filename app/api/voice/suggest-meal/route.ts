import { NextRequest, NextResponse } from "next/server";
import { getTodayNutrition, getHealthProfile, getFoodLibrary } from "@/lib/notion";
import { getCycleEntries, calculateCycleStatus, getPhaseGuidance } from "@/lib/cycle";
import { dailyTotals, remainingNutrients } from "@/lib/nutrition";
import type { NutrientValues, FoodItem } from "@/lib/types";

interface SuggestMealRequest {
  mealType: "Breakfast" | "Lunch" | "Dinner" | "Snack";
  notes?: string;
}

function defaultTargets(): NutrientValues {
  return {
    calories: 1800, protein: 90, carbs: 200, fat: 50, fiber: 25,
    sugar: 30, saturatedFat: 13, iron: 18, zinc: 8, magnesium: 310,
    calcium: 1000, b12: 2.4, vitaminD: 600, folate: 400,
    potassium: 2600, sodium: 2300,
  };
}

// Meal-type → typical share of remaining day's calories
const MEAL_SHARE: Record<string, number> = {
  Breakfast: 0.30,
  Lunch: 0.35,
  Dinner: 0.35,
  Snack: 0.15,
};

function scoreFood(food: FoodItem, targetCal: number, targetProtein: number, phase: string | null): number {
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

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as SuggestMealRequest;
    const mealType = body.mealType;
    const notes = body.notes ?? "";
    const today = new Date().toISOString().split("T")[0];

    const [meals, profile, foods, cycleEntries] = await Promise.all([
      getTodayNutrition(today),
      getHealthProfile(),
      getFoodLibrary(),
      getCycleEntries(10),
    ]);

    const consumed = dailyTotals(meals);
    const targets = defaultTargets();
    if (profile) {
      targets.calories = profile.calorieTarget || targets.calories;
      targets.protein = profile.proteinTarget || targets.protein;
    }
    const remaining = remainingNutrients(targets, consumed);

    const cycleStatus = calculateCycleStatus(cycleEntries);
    const phase = cycleStatus?.currentPhase ?? null;
    const phaseGuidance = cycleStatus
      ? getPhaseGuidance(cycleStatus.currentPhase, cycleStatus.phaseDay, cycleStatus.phaseTotalDays)
      : null;

    // Target for THIS meal: share of remaining calories
    const share = MEAL_SHARE[mealType] ?? 0.3;
    const targetCal = Math.max(150, Math.round(remaining.calories * share));
    const targetProtein = Math.max(10, Math.round(remaining.protein * share));

    // Filter food library to relevant category, score, take top 3
    const candidates = foods.filter((f) => {
      // Snack/Beverage matches Snack; otherwise category must match
      if (mealType === "Snack") return f.category === "Snack" || f.category === "Beverage";
      return f.category === mealType;
    });

    const ranked = candidates
      .map((f) => ({ food: f, score: scoreFood(f, targetCal, targetProtein, phase) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);

    const suggestions = ranked.map(({ food }) => ({
      name: food.name,
      portion: food.customPortion || `1 serving`,
      calories: Math.round(food.nutrients.calories),
      protein_g: Math.round(food.nutrients.protein),
      carbs_g: Math.round(food.nutrients.carbs),
      fat_g: Math.round(food.nutrients.fat),
      cuisine: food.cuisine,
    }));

    return NextResponse.json({
      meal_type: mealType,
      target_calories_for_this_meal: targetCal,
      target_protein_for_this_meal: targetProtein,
      remaining_today: {
        calories: Math.round(remaining.calories),
        protein_g: Math.round(remaining.protein),
        fat_g: Math.round(remaining.fat),
        fiber_g: Math.round(remaining.fiber),
      },
      cycle_phase: phase,
      phase_nutrition_note: phaseGuidance?.nutrition ?? null,
      user_notes: notes,
      suggestions,
      fallback_message:
        suggestions.length === 0
          ? `No matching foods found in library for ${mealType}. Suggest something based on remaining macros and the cycle phase from your own knowledge.`
          : null,
    });
  } catch (error) {
    console.error("Suggest meal error:", error);
    return NextResponse.json({ error: "Failed to suggest meal" }, { status: 500 });
  }
}
