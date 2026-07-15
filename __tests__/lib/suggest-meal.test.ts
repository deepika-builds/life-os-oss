import { describe, it, expect, vi, afterEach } from "vitest";
import { suggestOptions, computeMealTarget, isWeekendVibe, type SuggestInput } from "@/lib/suggest-meal";
import type { FoodItem, NutrientValues } from "@/lib/types";

const nutrients = (overrides: Partial<NutrientValues> = {}): NutrientValues => ({
  calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, saturatedFat: 0,
  iron: 0, zinc: 0, magnesium: 0, calcium: 0, b12: 0, vitaminD: 0, folate: 0,
  potassium: 0, sodium: 0,
  ...overrides,
});

const food = (overrides: Partial<FoodItem> & { id: string }): FoodItem => ({
  name: overrides.id,
  category: "Lunch",
  cuisine: "South Indian",
  servingSize: 200,
  customPortion: "1 serving",
  frequency: "Regular",
  source: "Home-cooked",
  nutrients: nutrients(),
  ...overrides,
});

afterEach(() => {
  vi.useRealTimers();
});

describe("suggestOptions", () => {
  it("returns [] for an empty library", () => {
    const input: SuggestInput = {
      mealType: "Lunch",
      library: [],
      remaining: nutrients({ calories: 1200, protein: 60 }),
      phase: null,
    };
    expect(suggestOptions(input)).toEqual([]);
  });

  it("returns [] when no library item matches the requested meal category", () => {
    const input: SuggestInput = {
      mealType: "Lunch",
      library: [food({ id: "b1", category: "Breakfast", nutrients: nutrients({ calories: 300, protein: 10 }) })],
      remaining: nutrients({ calories: 1200, protein: 60 }),
      phase: null,
    };
    expect(suggestOptions(input)).toEqual([]);
  });

  it("scores candidates and gives a phase-aware bonus (menstrual + iron-rich wins)", () => {
    // remaining=1200, Lunch share=0.35 → targetCal=420
    const ironRich = food({
      id: "iron-rich", nutrients: nutrients({ calories: 420, protein: 15, iron: 5 }),
    });
    const noIron = food({
      id: "no-iron", nutrients: nutrients({ calories: 420, protein: 15, iron: 0 }),
    });
    const input: SuggestInput = {
      mealType: "Lunch",
      library: [noIron, ironRich],
      remaining: nutrients({ calories: 1200, protein: 60 }),
      phase: "Menstrual",
    };
    const options = suggestOptions(input);
    const singles = options.filter((o) => o.items.length === 1);
    expect(singles[0].items[0].id).toBe("iron-rich");
    expect(singles[0].reason).toBe("iron-rich for menstrual phase");
  });

  // Like-for-like against the PRE-refactor voice route (git bf35939): the
  // route's ranking score was scoreFood + cuisineRank + frequencyScore.
  // With a fixed weekday clock and the inputs below, that hand-computes to:
  //   targetCal = round(1200 * 0.35) = 420, targetProtein = round(60 * .35) = 21
  //   scoreFood (all: 420 kcal, 21 g protein, no phase) = -0 + min(1, 1.2)*0.5 = 0.5
  //   B roti-sabzi:      0.5 + cuisine (2-0)*0.4 = 0.8 + weekday Daily Staple +0.3 → 1.6
  //   A andhra-veg-meal: 0.5 + cuisine (2-1)*0.4 = 0.4 + weekday Occasional  -0.1 → 0.8
  //   C pasta:           0.5 + cuisine 0 (not in prefs) + weekday Regular    +0.1 → 0.6
  // Library order is deliberately [A, C, B] so only correct scoring can
  // produce the expected B > A > C order the original route emitted.
  it("reproduces the pre-refactor voice route's ranking (cuisine + weekday frequency signals)", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2024-06-12T12:00:00Z")); // Wednesday noon UTC (tests run TZ=UTC)
    expect(isWeekendVibe()).toBe(false);

    const a = food({ id: "andhra-veg-meal", cuisine: "South Indian", frequency: "Occasional", nutrients: nutrients({ calories: 420, protein: 21 }) });
    const b = food({ id: "roti-sabzi", cuisine: "North Indian", frequency: "Daily Staple", nutrients: nutrients({ calories: 420, protein: 21 }) });
    const c = food({ id: "pasta", cuisine: "Continental", frequency: "Regular", nutrients: nutrients({ calories: 420, protein: 21 }) });

    const input: SuggestInput = {
      mealType: "Lunch",
      library: [a, c, b],
      remaining: nutrients({ calories: 1200, protein: 60 }),
      phase: null,
      preferredCuisines: ["North Indian", "South Indian"],
    };
    const singles = suggestOptions(input).filter((o) => o.items.length === 1);

    expect(singles.map((o) => o.items[0].id)).toEqual(["roti-sabzi", "andhra-veg-meal", "pasta"]);
    expect(singles[0].score).toBeCloseTo(1.6, 10);
    expect(singles[1].score).toBeCloseTo(0.8, 10);
    expect(singles[2].score).toBeCloseTo(0.6, 10);
  });

  it("flips the frequency bias on a weekend (Occasional outranks Daily Staple)", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2024-06-15T12:00:00Z")); // Saturday noon UTC
    expect(isWeekendVibe()).toBe(true);

    // Same fixture as the weekday test: A = 0.5 + 0.4 + 0.7 = 1.6 now beats
    // B = 0.5 + 0.8 - 0.6 = 0.7 (per the original route's weekend novelty bias).
    const a = food({ id: "andhra-veg-meal", cuisine: "South Indian", frequency: "Occasional", nutrients: nutrients({ calories: 420, protein: 21 }) });
    const b = food({ id: "roti-sabzi", cuisine: "North Indian", frequency: "Daily Staple", nutrients: nutrients({ calories: 420, protein: 21 }) });

    const input: SuggestInput = {
      mealType: "Lunch",
      library: [b, a],
      remaining: nutrients({ calories: 1200, protein: 60 }),
      phase: null,
      preferredCuisines: ["North Indian", "South Indian"],
    };
    const singles = suggestOptions(input).filter((o) => o.items.length === 1);
    expect(singles[0].items[0].id).toBe("andhra-veg-meal");
  });

  it("applies no cuisine bonus when preferredCuisines is omitted", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2024-06-12T12:00:00Z")); // weekday, so frequency ties below
    const north = food({ id: "north", cuisine: "North Indian", frequency: "Regular", nutrients: nutrients({ calories: 300, protein: 10 }) });
    const better = food({ id: "better-fit", cuisine: "Other", frequency: "Regular", nutrients: nutrients({ calories: 420, protein: 21 }) });

    const input: SuggestInput = {
      mealType: "Lunch",
      library: [north, better],
      remaining: nutrients({ calories: 1200, protein: 60 }),
      phase: null,
    };
    const singles = suggestOptions(input).filter((o) => o.items.length === 1);
    // Without a cuisine list, only calorie/protein fit decides: better-fit wins.
    expect(singles[0].items[0].id).toBe("better-fit");
  });

  it("forms a complementary pair when a single item doesn't cover the target", () => {
    // remaining=1200, Lunch share=0.35 → targetCal=420
    const a = food({ id: "a", nutrients: nutrients({ calories: 200, protein: 10 }) });
    const b = food({ id: "b", nutrients: nutrients({ calories: 210, protein: 10 }) }); // a+b=410, within 20% band
    const input: SuggestInput = {
      mealType: "Lunch",
      library: [a, b],
      remaining: nutrients({ calories: 1200, protein: 60 }),
      phase: null,
    };
    const options = suggestOptions(input);
    const pairs = options.filter((o) => o.items.length === 2);
    expect(pairs.length).toBeGreaterThan(0);
    expect(pairs[0].combinedCalories).toBe(410);
    const ids = pairs[0].items.map((f) => f.id).sort();
    expect(ids).toEqual(["a", "b"]);
  });

  // Audit obs #234 (2026-05-09): pairing dead-zones when the meal-share
  // target is low. Explicit case: the meal-share target lands below the
  // lightest allowed item — must fall back to the lightest items, never [].
  it("falls back to the lightest items instead of [] when the target is below the lightest item (dead zone, audit obs #234)", () => {
    // remaining=0 → raw share is 0, floored to 150 by computeMealTarget.
    // The lightest library item (180 kcal) is still above that floor, so the
    // normal scoring/pairing walk has nothing realistic to rank — this must
    // fall back to the lightest items rather than returning [].
    const { targetCal } = computeMealTarget("Lunch", nutrients({ calories: 0, protein: 0 }));
    const lightest = food({ id: "lightest", nutrients: nutrients({ calories: 180, protein: 8 }) });
    const heavier = food({ id: "heavier", nutrients: nutrients({ calories: 350, protein: 20 }) });
    expect(targetCal).toBeLessThan(180);

    const input: SuggestInput = {
      mealType: "Lunch",
      library: [heavier, lightest],
      remaining: nutrients({ calories: 0, protein: 0 }),
      phase: null,
    };
    const options = suggestOptions(input);
    expect(options.length).toBeGreaterThan(0);
    expect(options[0].items[0].id).toBe("lightest");
    expect(options.every((o) => o.reason === "lightest options — you're nearly at your target")).toBe(true);
  });

  it("dead-zone fallback returns at most `limit` items", () => {
    const items = [180, 190, 200, 210].map((cal, i) =>
      food({ id: `f${i}`, nutrients: nutrients({ calories: cal, protein: 8 }) })
    );
    const input: SuggestInput = {
      mealType: "Lunch",
      library: items,
      remaining: nutrients({ calories: 0, protein: 0 }),
      phase: null,
    };
    expect(suggestOptions(input, 2)).toHaveLength(2);
  });
});

describe("computeMealTarget", () => {
  it("takes the meal-type share of remaining calories/protein", () => {
    const { targetCal, targetProtein } = computeMealTarget("Lunch", nutrients({ calories: 1200, protein: 60 }));
    expect(targetCal).toBe(420); // 1200 * 0.35
    expect(targetProtein).toBe(21); // 60 * 0.35
  });

  it("floors calorie target at 150 and protein target at 10", () => {
    const { targetCal, targetProtein } = computeMealTarget("Snack", nutrients({ calories: 0, protein: 0 }));
    expect(targetCal).toBe(150);
    expect(targetProtein).toBe(10);
  });
});
