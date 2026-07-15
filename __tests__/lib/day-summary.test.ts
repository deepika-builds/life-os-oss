import { describe, it, expect } from "vitest";
import { buildDaySummary, type DaySummaryInput } from "@/lib/day-summary";
import { emptyNutrients } from "@/lib/constants";
import type { DailyNutritionLog, HealthProfile } from "@/lib/types";
import type { CycleStatus } from "@/lib/cycle";
import type { FitnessEntry } from "@/lib/fitness";
import type { WellnessEntry } from "@/lib/wellness";
import type { SkincareEntry } from "@/lib/skincare";

// ── Fixtures ────────────────────────────────────────────────────────────────

function meal(overrides: Partial<DailyNutritionLog> = {}): DailyNutritionLog {
  return {
    id: "m1",
    date: "2026-07-05",
    name: "Something",
    mealType: "Breakfast",
    inputMethod: "Manual",
    nutrients: emptyNutrients(),
    ...overrides,
  };
}

const profile: HealthProfile = {
  id: "p1",
  weight: 60, height: 165, age: 28,
  bodyFatPercent: 20, muscleMass: 45, bmr: 1400, tdee: 1700,
  calorieTarget: 1800, proteinTarget: 100, satFatLimit: 15,
  stepGoal: 10_000, targetWeight: 55, targetBodyFatPercent: 18,
  expectedMeals: 3,
};

const fitness: FitnessEntry = {
  id: "f1", date: "2026-07-05", steps: 8000, activeCalories: 400,
  restingCalories: 1200, workouts: [], moveRingPercent: 60,
  exerciseRingPercent: 50, standRingPercent: 40, vo2Max: 42,
};

const cycleStatus: CycleStatus = {
  currentPhase: "Luteal", cycleDay: 16, cycleLength: 34, periodLength: 4,
  periodStart: "2026-06-20", periodEnd: "2026-06-23", phaseDay: 1, phaseTotalDays: 17,
  phases: [], recentCycles: [], nextPeriodDate: "2026-07-24", daysUntilPeriod: 19,
};

function baseInput(overrides: Partial<DaySummaryInput> = {}): DaySummaryInput {
  return {
    date: "2026-07-05",
    hour: 9,
    meals: [],
    profile,
    fitness: null,
    wellness: null,
    skincare: null,
    cycleStatus: null,
    ...overrides,
  };
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe("buildDaySummary", () => {
  it("greeting reflects the hour arg", () => {
    expect(buildDaySummary(baseInput({ hour: 6 })).greeting).toBe("Good morning");
    expect(buildDaySummary(baseInput({ hour: 13 })).greeting).toBe("Good afternoon");
    expect(buildDaySummary(baseInput({ hour: 20 })).greeting).toBe("Good evening");
    expect(buildDaySummary(baseInput({ hour: 11 })).greeting).toBe("Good morning");
    expect(buildDaySummary(baseInput({ hour: 16 })).greeting).toBe("Good afternoon");
    expect(buildDaySummary(baseInput({ hour: 17 })).greeting).toBe("Good evening");
  });

  it("food tick is true when the meal-group count reaches expectedMeals", () => {
    const meals = [
      meal({ id: "a", mealType: "Breakfast" }),
      meal({ id: "b", mealType: "Lunch" }),
      meal({ id: "c", mealType: "Dinner" }),
    ];
    const summary = buildDaySummary(baseInput({ meals }));
    expect(summary.cards.food.tick).toBe(true);
    expect(summary.close.food).toBe(true);
    expect(summary.cards.food.mealsIn).toBe(3);
  });

  it("food tick is false when fewer meal groups than expected", () => {
    const meals = [
      meal({ id: "a", mealType: "Breakfast" }),
      // two rows in the SAME group only count once
      meal({ id: "b", mealType: "Lunch" }),
      meal({ id: "c", mealType: "Lunch" }),
    ];
    const summary = buildDaySummary(baseInput({ meals }));
    expect(summary.cards.food.mealsIn).toBe(2); // Breakfast + Lunch
    expect(summary.cards.food.tick).toBe(false);
  });

  it("voice line picks the protein-gap message when protein is low", () => {
    const meals = [
      meal({ nutrients: { ...emptyNutrients(), calories: 500, protein: 20 } }),
    ];
    const summary = buildDaySummary(baseInput({ meals }));
    // protein 20 < 60% of 100 = 60
    expect(summary.voiceLine.text.toLowerCase()).toContain("protein");
    expect(summary.voiceLine.emphasis).toBeTruthy();
  });

  it("does NOT pick the protein-gap line when protein is on track", () => {
    const meals = [
      meal({ nutrients: { ...emptyNutrients(), calories: 500, protein: 80 } }),
    ];
    const summary = buildDaySummary(baseInput({ meals }));
    expect(summary.voiceLine.text.toLowerCase()).not.toContain("protein's trailing");
  });

  it("groups meals by type and sums kcal per group", () => {
    const meals = [
      meal({ id: "a", name: "Idli", mealType: "Breakfast", nutrients: { ...emptyNutrients(), calories: 150 } }),
      meal({ id: "b", name: "Chutney", mealType: "Breakfast", nutrients: { ...emptyNutrients(), calories: 90 } }),
      meal({ id: "c", name: "Dal rice", mealType: "Lunch", nutrients: { ...emptyNutrients(), calories: 500 } }),
    ];
    const summary = buildDaySummary(baseInput({ meals }));
    expect(summary.meals).toHaveLength(2);
    const breakfast = summary.meals.find((m) => m.mealType === "Breakfast")!;
    expect(breakfast.totalKcal).toBe(240);
    expect(breakfast.items.map((i) => i.name)).toEqual(["Idli", "Chutney"]);
    const lunch = summary.meals.find((m) => m.mealType === "Lunch")!;
    expect(lunch.totalKcal).toBe(500);
  });

  it("orders meal groups by MEAL_TYPES order (Breakfast before Lunch before Dinner)", () => {
    const meals = [
      meal({ id: "d", name: "Roti", mealType: "Dinner" }),
      meal({ id: "b", name: "Toast", mealType: "Breakfast" }),
    ];
    const summary = buildDaySummary(baseInput({ meals }));
    expect(summary.meals.map((m) => m.mealType)).toEqual(["Breakfast", "Dinner"]);
  });

  it("phaseWord is '<Phase> <cycleDay>' from cycle status", () => {
    const summary = buildDaySummary(baseInput({ cycleStatus }));
    expect(summary.phaseWord).toBe("Luteal 16");
  });

  it("phaseWord is null when there is no cycle status", () => {
    expect(buildDaySummary(baseInput({ cycleStatus: null })).phaseWord).toBeNull();
  });

  it("empty day → all-false ticks, null-safe cards, closed false", () => {
    const summary = buildDaySummary(baseInput());
    expect(summary.close).toEqual({ food: false, move: false, mind: false, skin: false, closed: false });
    expect(summary.cards.food.tick).toBe(false);
    expect(summary.cards.move.tick).toBe(false);
    expect(summary.cards.mind.tick).toBe(false);
    expect(summary.cards.skin.tick).toBe(false);
    expect(summary.cards.move.steps).toBe(0);
    expect(summary.cards.mind.state).toBe("—");
    expect(summary.cards.skin.state).toBe("—");
    expect(summary.meals).toEqual([]);
  });

  it("move card reflects fitness steps + active kcal and ticks on step goal", () => {
    const summary = buildDaySummary(baseInput({
      fitness: { ...fitness, steps: 10_500, activeCalories: 520 },
    }));
    expect(summary.cards.move.steps).toBe(10_500);
    expect(summary.cards.move.activeKcal).toBe(520);
    expect(summary.cards.move.tick).toBe(true);
  });

  it("mind card shows the mood label and ticks when mood is set", () => {
    const wellness: WellnessEntry = {
      id: "w1", date: "2026-07-05", time: "", moodScore: "4", moodTags: [],
      journalEntry: "", journalPrompt: "", meditationDone: false,
      meditationDuration: 0, meditationType: "", cyclePhase: "",
    };
    const summary = buildDaySummary(baseInput({ wellness }));
    expect(summary.cards.mind.tick).toBe(true);
    expect(summary.cards.mind.state).not.toBe("—");
  });

  it("skin card ticks only on PM done; AM alone shows 'AM' but no tick", () => {
    const amOnly: SkincareEntry = {
      id: "s1", date: "2026-07-05", amDone: true, amProducts: [],
      pmDone: false, pmProducts: [], skinNotes: "",
    };
    const amSummary = buildDaySummary(baseInput({ skincare: amOnly }));
    expect(amSummary.cards.skin.state).toBe("AM");
    expect(amSummary.cards.skin.tick).toBe(false);

    const pmDone: SkincareEntry = { ...amOnly, pmDone: true };
    const pmSummary = buildDaySummary(baseInput({ skincare: pmDone }));
    expect(pmSummary.cards.skin.state).toBe("PM");
    expect(pmSummary.cards.skin.tick).toBe(true);
  });

  it("food card kcalLeft never goes negative", () => {
    const meals = [
      meal({ nutrients: { ...emptyNutrients(), calories: 2500, protein: 120 } }),
    ];
    const summary = buildDaySummary(baseInput({ meals }));
    expect(summary.cards.food.kcalLeft).toBe(0);
  });

  it("passes raw logs through for the editable meal rows", () => {
    const summary = buildDaySummary(baseInput());
    expect(summary.logs).toEqual(baseInput().meals);
  });

  it("food note flags an over-target day instead of a silent 0", () => {
    const big = meal({
      nutrients: { ...emptyNutrients(), calories: 2100, protein: 80 },
    });
    const s = buildDaySummary(baseInput({ meals: [big] }));
    expect(s.cards.food.kcalLeft).toBe(0);
    expect(s.cards.food.note).toBe("300 kcal over target");
  });

  it("food note is unchanged when under target", () => {
    const s = buildDaySummary(baseInput({ meals: [] }));
    expect(s.cards.food.note).toBe("Nothing logged yet");
  });
});
