import { NextRequest, NextResponse } from "next/server";
import { localDateString } from "@/lib/date";
import { getRequestStorage } from "@/lib/storage/request";
import { calculateCycleStatus, getPhaseGuidance } from "@/lib/cycle";
import { dailyTotals, remainingNutrients } from "@/lib/nutrition";
import type { NutrientValues, FoodItem } from "@/lib/types";
import { USER_PREFS, isFoodAllowed } from "@/lib/voice-context/user-preferences";
import { sanitizeForPrompt } from "@/lib/sanitize";
import { suggestMealSchema } from "@/lib/schemas/voice";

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

// True if it's currently Friday evening / Sat / Sun in the user's locale
function isWeekendVibe(): boolean {
  const d = new Date();
  return d.getDay() === 0 || d.getDay() === 6 || (d.getDay() === 5 && d.getHours() >= 18);
}

function frequencyScore(food: FoodItem, weekend: boolean): number {
  // Weekday: stick to staples (predictable, on-plan)
  // Weekend: bias toward novelty / Occasional foods
  if (food.frequency === "Daily Staple") return weekend ? -0.6 : 0.3;
  if (food.frequency === "Regular") return weekend ? 0.2 : 0.1;
  if (food.frequency === "Occasional") return weekend ? 0.7 : -0.1;
  return 0;
}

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

    // Filter food library to relevant category + dietary preferences
    const candidates = foods.filter((f) => {
      if (!isFoodAllowed(f.name)) return false;
      if (mealType === "Snack") return f.category === "Snack" || f.category === "Beverage";
      return f.category === mealType;
    });

    // Soft cuisine preference boost
    const cuisineRank = (food: FoodItem): number => {
      const idx = USER_PREFS.cuisinePreference.indexOf(food.cuisine);
      return idx === -1 ? 0 : (USER_PREFS.cuisinePreference.length - idx) * 0.4;
    };

    const weekend = isWeekendVibe();

    const ranked = candidates
      .map((f) => ({
        food: f,
        score:
          scoreFood(f, targetCal, targetProtein, phase) +
          cuisineRank(f) +
          frequencyScore(f, weekend),
      }))
      .sort((a, b) => b.score - a.score);

    // Single-item suggestions (top 3 by score)
    const singles = ranked.slice(0, 3).map(({ food }) => formatItem(food, targetCal));

    // Pair combinations — for each top single, find a complement that fills the gap
    const pairs: ReturnType<typeof formatPair>[] = [];
    const topForPairs = ranked.slice(0, 5);
    const seenPairs = new Set<string>();
    for (const a of topForPairs) {
      const aGap = targetCal - a.food.nutrients.calories;
      if (aGap < 80) continue; // already close enough alone
      // Find best complement to fill the gap
      const candidatesB = candidates.filter((b) => b.id !== a.food.id);
      let bestB: { food: FoodItem; combinedCal: number } | null = null;
      let bestDelta = Infinity;
      for (const b of candidatesB) {
        const combined = a.food.nutrients.calories + b.nutrients.calories;
        const delta = Math.abs(combined - targetCal);
        if (delta < bestDelta && combined <= targetCal * 1.25) {
          bestDelta = delta;
          bestB = { food: b, combinedCal: combined };
        }
      }
      if (bestB && bestDelta < targetCal * 0.2) {
        const key = [a.food.id, bestB.food.id].sort().join("|");
        if (!seenPairs.has(key)) {
          seenPairs.add(key);
          pairs.push(formatPair(a.food, bestB.food, targetCal));
        }
      }
      if (pairs.length >= 2) break;
    }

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
