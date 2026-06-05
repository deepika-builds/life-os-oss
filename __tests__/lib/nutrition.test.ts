import { describe, it, expect } from "vitest";
import {
  multiplyNutrients,
  sumNutrients,
  dailyTotals,
  remainingNutrients,
  macroPercentages,
} from "@/lib/nutrition";
import { emptyNutrients } from "@/lib/constants";
import type { NutrientValues, DailyNutritionLog } from "@/lib/types";

function n(overrides: Partial<NutrientValues> = {}): NutrientValues {
  return { ...emptyNutrients(), ...overrides };
}

function meal(overrides: Partial<DailyNutritionLog> = {}): DailyNutritionLog {
  return {
    id: "m1",
    date: "2024-01-01",
    mealType: "Breakfast",
    inputMethod: "Manual",
    nutrients: emptyNutrients(),
    ...overrides,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
describe("multiplyNutrients", () => {
  it("scales all nutrients by the given quantity", () => {
    const result = multiplyNutrients(n({ calories: 100, protein: 10, carbs: 20, fat: 5 }), 2);
    expect(result.calories).toBe(200);
    expect(result.protein).toBe(20);
    expect(result.carbs).toBe(40);
    expect(result.fat).toBe(10);
  });

  it("multiplies by 0 returns all zeros", () => {
    const result = multiplyNutrients(n({ calories: 500, protein: 50 }), 0);
    expect(result.calories).toBe(0);
    expect(result.protein).toBe(0);
  });

  it("handles fractional quantities with 1-decimal rounding", () => {
    const result = multiplyNutrients(n({ protein: 1 }), 1 / 3);
    // 1 * (1/3) * 10 = 3.333 → round → 3 → /10 = 0.3
    expect(result.protein).toBe(0.3);
  });

  it("does not mutate the input object", () => {
    const original = n({ calories: 200 });
    multiplyNutrients(original, 3);
    expect(original.calories).toBe(200);
  });

  it("multiplies every NUTRIENT_KEY, not just the big four", () => {
    const result = multiplyNutrients(n({ iron: 10, b12: 2.4, sodium: 300 }), 2);
    expect(result.iron).toBe(20);
    expect(result.b12).toBe(4.8);
    expect(result.sodium).toBe(600);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe("sumNutrients", () => {
  it("sums calories and protein across multiple items", () => {
    const result = sumNutrients([n({ calories: 100, protein: 10 }), n({ calories: 200, protein: 20 })]);
    expect(result.calories).toBe(300);
    expect(result.protein).toBe(30);
  });

  it("returns zeros for an empty array", () => {
    const result = sumNutrients([]);
    expect(result.calories).toBe(0);
    expect(result.protein).toBe(0);
  });

  it("returns the single item unchanged for a one-element array", () => {
    const result = sumNutrients([n({ calories: 150, fiber: 3.5 })]);
    expect(result.calories).toBe(150);
    expect(result.fiber).toBe(3.5);
  });

  it("treats missing keys as 0", () => {
    const partial = { calories: 100 } as NutrientValues; // other keys undefined
    const result = sumNutrients([partial, n({ calories: 50 })]);
    expect(result.calories).toBe(150);
    expect(result.protein).toBe(0);
  });

  it("rounds sums to 1 decimal place", () => {
    const result = sumNutrients([n({ fat: 1.1 }), n({ fat: 1.1 }), n({ fat: 1.1 })]);
    // 3.3 rounds fine; test to confirm no floating-point drift
    expect(result.fat).toBe(3.3);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe("dailyTotals", () => {
  it("aggregates nutrients from all meals", () => {
    const meals = [
      meal({ nutrients: n({ calories: 400, protein: 30 }) }),
      meal({ id: "m2", mealType: "Lunch", nutrients: n({ calories: 600, protein: 40 }) }),
    ];
    const result = dailyTotals(meals);
    expect(result.calories).toBe(1000);
    expect(result.protein).toBe(70);
  });

  it("returns all zeros when no meals logged", () => {
    expect(dailyTotals([]).calories).toBe(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe("remainingNutrients", () => {
  it("subtracts consumed from target", () => {
    const result = remainingNutrients(n({ calories: 1800, protein: 90 }), n({ calories: 600, protein: 30 }));
    expect(result.calories).toBe(1200);
    expect(result.protein).toBe(60);
  });

  it("returns negative values when consumed exceeds target", () => {
    const result = remainingNutrients(n({ calories: 1800 }), n({ calories: 2200 }));
    expect(result.calories).toBe(-400);
  });

  it("returns zero when consumed equals target", () => {
    const result = remainingNutrients(n({ calories: 1800 }), n({ calories: 1800 }));
    expect(result.calories).toBe(0);
  });

  it("rounds differences to 1 decimal", () => {
    const result = remainingNutrients(n({ fat: 50 }), n({ fat: 33.3 }));
    expect(result.fat).toBe(16.7);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe("macroPercentages", () => {
  it("calculates correct macro split", () => {
    // protein 100g = 400 kcal, carbs 100g = 400 kcal, fat 50g = 450 kcal → total 1250
    const result = macroPercentages(n({ protein: 100, carbs: 100, fat: 50 }));
    expect(result.protein).toBe(Math.round((400 / 1250) * 100)); // 32
    expect(result.carbs).toBe(Math.round((400 / 1250) * 100));   // 32
    expect(result.fat).toBe(Math.round((450 / 1250) * 100));     // 36
  });

  it("returns all zeros when total calories from macros is 0", () => {
    expect(macroPercentages(emptyNutrients())).toEqual({ protein: 0, carbs: 0, fat: 0 });
  });

  it("sums to approximately 100", () => {
    const result = macroPercentages(n({ protein: 50, carbs: 200, fat: 70 }));
    expect(result.protein + result.carbs + result.fat).toBeGreaterThanOrEqual(98);
    expect(result.protein + result.carbs + result.fat).toBeLessThanOrEqual(102);
  });

  it("handles 100% protein diet", () => {
    const result = macroPercentages(n({ protein: 100, carbs: 0, fat: 0 }));
    expect(result.protein).toBe(100);
    expect(result.carbs).toBe(0);
    expect(result.fat).toBe(0);
  });

  it("handles 100% fat diet", () => {
    const result = macroPercentages(n({ protein: 0, carbs: 0, fat: 100 }));
    expect(result.protein).toBe(0);
    expect(result.carbs).toBe(0);
    expect(result.fat).toBe(100);
  });
});
