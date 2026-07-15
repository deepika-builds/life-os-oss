import { describe, it, expect, vi } from "vitest";
import { NextRequest } from "next/server";
import { suggestOptions } from "@/lib/suggest-meal";
import type { FoodItem, NutrientValues } from "@/lib/types";

// suggest-meal's POST route resolves data through getRequestStorage() (self-
// host/test mode → the Notion adapter isn't touched at all here because we
// stub the resolver directly, matching the pattern in foods-search.test.ts).
vi.mock("@/lib/storage/request", () => ({
  getRequestStorage: vi.fn(async () => ({
    getTodayNutrition: vi.fn(async () => []),
    getHealthProfile: vi.fn(async () => null),
    getFoodLibrary: vi.fn(async () => [
      {
        id: "f1", name: "Idli sambar", category: "Breakfast", cuisine: "South Indian",
        servingSize: 200, customPortion: "2 idlis + sambar",
        nutrients: { calories: 220, protein: 8, carbs: 40, fat: 3, fiber: 4, sugar: 2, saturatedFat: 1, iron: 2, zinc: 1, magnesium: 30, calcium: 60, b12: 0, vitaminD: 0, folate: 20, potassium: 200, sodium: 400 },
        frequency: "Daily Staple", source: "Home-cooked",
      },
      {
        id: "f2", name: "Poha", category: "Breakfast", cuisine: "North Indian",
        servingSize: 180, customPortion: "1 bowl",
        nutrients: { calories: 260, protein: 6, carbs: 45, fat: 6, fiber: 3, sugar: 3, saturatedFat: 2, iron: 3, zinc: 1, magnesium: 25, calcium: 30, b12: 0, vitaminD: 0, folate: 15, potassium: 180, sodium: 350 },
        frequency: "Regular", source: "Home-cooked",
      },
    ]),
    getCycleEntries: vi.fn(async () => []),
  })),
}));

// This test is written against the route's CURRENT (pre-refactor) response
// shape and asserts key structure only, per the Task 1 brief's "voice-shape
// stability" requirement: the voice agent's prompt splicing depends on these
// exact keys existing, not on the underlying scored values. Run this test
// both before and after the lib/suggest-meal.ts extraction — it must stay
// green across the refactor.
import { POST } from "@/app/api/voice/suggest-meal/route";

function req(body: unknown): NextRequest {
  return new NextRequest("https://app.example.com/api/voice/suggest-meal", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

describe("POST /api/voice/suggest-meal — voice response shape", () => {
  it("has the exact top-level key set the voice agent's prompt depends on", async () => {
    const res = await POST(req({ mealType: "Breakfast" }));
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(Object.keys(body).sort()).toEqual(
      [
        "meal_type",
        "target_calories_for_this_meal",
        "target_protein_for_this_meal",
        "remaining_today",
        "cycle_phase",
        "phase_nutrition_note",
        "user_notes",
        "mode",
        "single_options",
        "paired_options",
        "guidance",
      ].sort()
    );
  });

  it("has the exact remaining_today sub-key set", async () => {
    const res = await POST(req({ mealType: "Breakfast" }));
    const body = await res.json();
    expect(Object.keys(body.remaining_today).sort()).toEqual(
      ["calories", "protein_g", "fat_g", "fiber_g"].sort()
    );
  });

  it("has the exact single_options item key set when options are returned", async () => {
    const res = await POST(req({ mealType: "Breakfast" }));
    const body = await res.json();
    expect(Array.isArray(body.single_options)).toBe(true);
    expect(body.single_options.length).toBeGreaterThan(0);
    expect(Object.keys(body.single_options[0]).sort()).toEqual(
      ["name", "portion", "calories", "protein_g", "carbs_g", "fat_g", "cuisine", "coverage_pct"].sort()
    );
  });

  it("has the exact paired_options item key set when a pair is returned", async () => {
    // The two-item fixture (220 kcal + 260 kcal) is sized so the two combine
    // to land within the Breakfast target band and a pair actually forms —
    // asserting real output shape rather than a hand-copied key literal.
    const res = await POST(req({ mealType: "Breakfast" }));
    const body = await res.json();
    expect(Array.isArray(body.paired_options)).toBe(true);
    expect(body.paired_options.length).toBeGreaterThan(0);
    const pair = body.paired_options[0];
    expect(Object.keys(pair).sort()).toEqual(
      ["items", "combined_calories", "combined_protein_g", "combined_carbs_g", "combined_fat_g", "coverage_pct"].sort()
    );
    expect(Object.keys(pair.items[0]).sort()).toEqual(["name", "portion", "calories"].sort());
  });

  it("returns HTTP 400 on an invalid body", async () => {
    const res = await POST(req({ mealType: "Elevenses" }));
    expect(res.status).toBe(400);
  });

  it("reason copy scopes the kcal budget to the meal, not the day", () => {
    // The old copy said "fits your remaining N kcal" while N was a MEAL-SHARE
    // of the day's remaining — walkthrough saw "227" contradict the Food
    // card's "1,510 left". The voice route never serializes `reason`, so this
    // guards suggestOptions directly — that's the field the touch-UI route
    // (app/api/nutrition/suggest) serializes as-is.
    const nutrients = (calories: number, protein: number): NutrientValues => ({
      calories, protein, carbs: 40, fat: 5, fiber: 3, sugar: 2, saturatedFat: 1,
      iron: 2, zinc: 1, magnesium: 30, calcium: 50, b12: 0, vitaminD: 0,
      folate: 15, potassium: 200, sodium: 350,
    });
    const library: FoodItem[] = [
      {
        id: "f1", name: "Idli sambar", category: "Breakfast", cuisine: "South Indian",
        servingSize: 200, customPortion: "2 idlis + sambar",
        nutrients: nutrients(220, 8), frequency: "Daily Staple", source: "Home-cooked",
      },
      {
        id: "f2", name: "Poha", category: "Breakfast", cuisine: "North Indian",
        servingSize: 180, customPortion: "1 bowl",
        nutrients: nutrients(260, 6), frequency: "Regular", source: "Home-cooked",
      },
    ];
    // Plenty of budget left: Breakfast share 0.3 → target 450 kcal, well above
    // the lightest item (220), so the dead-zone fallback does NOT trigger and
    // 220+260=480 lands in the pair band — singles AND pairs both come back.
    const remaining = nutrients(1500, 80);

    const options = suggestOptions({ mealType: "Breakfast", library, remaining, phase: null });
    const reasons = options.map((o) => o.reason);

    expect(reasons.length).toBeGreaterThan(0);
    for (const reason of reasons) {
      expect(typeof reason).toBe("string");
      if (/kcal/.test(reason)) {
        expect(reason).toMatch(/this meal/);
        expect(reason).not.toMatch(/your remaining/);
      }
    }
    // At least one option must actually carry the kcal copy under this
    // fixture (phase=null → no phase-specific reason), or the loop is vacuous.
    expect(reasons.some((r) => /kcal/.test(r))).toBe(true);
  });
});
