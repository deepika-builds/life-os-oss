import { NextRequest, NextResponse } from "next/server";
import { localDateString } from "@/lib/date";
import { getRequestStorage } from "@/lib/storage/request";
import { calculateCycleStatus, getPhaseGuidance } from "@/lib/cycle";
import { dailyTotals, remainingNutrients } from "@/lib/nutrition";
import type { NutrientValues, FoodItem } from "@/lib/types";
import { deriveUserPrefs, isFoodAllowed } from "@/lib/user-profile";
import { sanitizeForPrompt } from "@/lib/sanitize";
import { suggestMealSchema } from "@/lib/schemas/voice";
import { suggestOptions, computeMealTarget, isWeekendVibe } from "@/lib/suggest-meal";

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

function formatItem(food: FoodItem, targetCal: number) {
  const cal = Math.round(food.nutrients.calories);
  return {
    // Food names/portions come from Notion (untrusted post-OSS) and this
    // payload is fed back into the voice agent's prompt — sanitize to defang
    // prompt-injection (P2-1).
    name: sanitizeForPrompt(food.name),
    portion: sanitizeForPrompt(food.customPortion || `1 serving`),
    calories: cal,
    protein_g: Math.round(food.nutrients.protein),
    carbs_g: Math.round(food.nutrients.carbs),
    fat_g: Math.round(food.nutrients.fat),
    cuisine: food.cuisine,
    coverage_pct: Math.round((cal / targetCal) * 100),
  };
}

function formatPair(a: FoodItem, b: FoodItem, targetCal: number) {
  const cal = Math.round(a.nutrients.calories + b.nutrients.calories);
  return {
    items: [
      { name: sanitizeForPrompt(a.name), portion: sanitizeForPrompt(a.customPortion || "1 serving"), calories: Math.round(a.nutrients.calories) },
      { name: sanitizeForPrompt(b.name), portion: sanitizeForPrompt(b.customPortion || "1 serving"), calories: Math.round(b.nutrients.calories) },
    ],
    combined_calories: cal,
    combined_protein_g: Math.round(a.nutrients.protein + b.nutrients.protein),
    combined_carbs_g: Math.round(a.nutrients.carbs + b.nutrients.carbs),
    combined_fat_g: Math.round(a.nutrients.fat + b.nutrients.fat),
    coverage_pct: Math.round((cal / targetCal) * 100),
  };
}

export async function POST(request: NextRequest) {
  try {
    const json = await request.json().catch(() => null);
    const parsed = suggestMealSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }
    const body = parsed.data as SuggestMealRequest;
    const mealType = body.mealType;
    const notes = body.notes ?? "";
    const today = localDateString();

    const storage = await getRequestStorage();
    const [meals, profile, foods, cycleEntries] = await Promise.all([
      storage.getTodayNutrition(today),
      storage.getHealthProfile(),
      storage.getFoodLibrary(),
      storage.getCycleEntries(10),
    ]);

    // Diet/cuisine preferences derived from the per-user profile (generic
    // defaults when unset) — replaces the formerly hardcoded USER_PREFS.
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
    const phaseGuidance = cycleStatus
      ? getPhaseGuidance(cycleStatus.currentPhase, cycleStatus.phaseDay, cycleStatus.phaseTotalDays)
      : null;

    // Target for THIS meal: share of remaining calories (lib/suggest-meal.ts)
    const { targetCal, targetProtein } = computeMealTarget(mealType, remaining);

    // Dietary preference filtering stays here (needs the per-user profile);
    // category filtering, scoring (incl. the cuisine boost + weekday/weekend
    // frequency bias), phase bonuses, pairing, and the dead-zone fallback all
    // live in lib/suggest-meal.ts, shared with the Phase C UI.
    const allowed = foods.filter((f) => isFoodAllowed(f.name, prefs));

    // isWeekendVibe is imported from the lib scorer so the mode/guidance text
    // below always agrees with the frequency bias applied to the ranking.
    const weekend = isWeekendVibe();

    const options = suggestOptions(
      { mealType, library: allowed, remaining, phase, preferredCuisines: prefs.cuisinePreference },
      3
    );
    const singles = options.filter((o) => o.items.length === 1).map((o) => formatItem(o.items[0], targetCal));
    const pairs = options
      .filter((o) => o.items.length === 2)
      .map((o) => formatPair(o.items[0], o.items[1], targetCal));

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
      phase_nutrition_note: phaseGuidance?.nutrition
        ? phaseGuidance.nutrition.replace(
            // Match a run of meat words separated by commas as ONE token, replace once
            /\b(?:chicken|fish|mutton|lamb|beef|pork|prawn|salmon|tuna)(?:\s*,\s*(?:chicken|fish|mutton|lamb|beef|pork|prawn|salmon|tuna))*\b/gi,
            "paneer, tofu, eggs"
          )
        : null,
      user_notes: sanitizeForPrompt(notes),
      mode: weekend ? "weekend" : "weekday",
      single_options: singles,
      paired_options: pairs,
      guidance: weekend
        ? `WEEKEND mode — bias the recommendation toward fun / novelty / something she hasn't had this week. Skip daily staples (chapati, plain rice, dal) unless she asks. Suggest ONE main + a small treat on the side ("...and grab a kulfi or something, it's Saturday"). Don't moralise about the indulgence.`
        : singles.length === 0
        ? `No ${mealType} items in library. Suggest something based on remaining macros and the cycle phase from your own knowledge.`
        : `WEEKDAY mode — predictable on-plan recommendation. Single items typically don't hit the full ${targetCal} cal target — prefer a pair, or recommend a 1.5x portion of a strong single. Don't read these out as a list — pick one to recommend, mention an alternative naturally.`,
    });
  } catch (error) {
    console.error("Suggest meal error:", error);
    return NextResponse.json({ error: "Failed to suggest meal" }, { status: 500 });
  }
}
