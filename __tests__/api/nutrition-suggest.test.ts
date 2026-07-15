import { describe, it, expect, vi } from "vitest";
import { NextRequest } from "next/server";

// Mirrors suggest-meal.test.ts's storage stub, but this is the Phase-C UI
// route (GET /api/nutrition/suggest) — no LLM/voice shaping, no
// sanitizeForPrompt, UI-shaped AnalyzedFood items straight off the library.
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
      {
        // Meat item — should be filtered out by isFoodAllowed once diet is
        // vegetarian on the profile below.
        id: "f3", name: "Chicken sandwich", category: "Breakfast", cuisine: "Continental",
        servingSize: 200, customPortion: "1 sandwich",
        nutrients: { calories: 300, protein: 20, carbs: 30, fat: 10, fiber: 2, sugar: 3, saturatedFat: 3, iron: 2, zinc: 1, magnesium: 20, calcium: 40, b12: 0.5, vitaminD: 0, folate: 10, potassium: 150, sodium: 500 },
        frequency: "Occasional", source: "Restaurant",
      },
    ]),
    getCycleEntries: vi.fn(async () => []),
  })),
}));

import { GET } from "@/app/api/nutrition/suggest/route";

function req(qs: string): NextRequest {
  return new NextRequest(`https://app.example.com/api/nutrition/suggest${qs}`);
}

describe("GET /api/nutrition/suggest", () => {
  it("returns { phase, options } shape", async () => {
    const res = await GET(req("?mealType=Breakfast&date=2026-07-07"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual(["phase", "options"].sort());
    expect(body.phase).toBeNull();
    expect(Array.isArray(body.options)).toBe(true);
  });

  it("returns UI-shaped, directly-loggable AnalyzedFood items", async () => {
    const res = await GET(req("?mealType=Breakfast&date=2026-07-07"));
    const body = await res.json();
    expect(body.options.length).toBeGreaterThan(0);
    const option = body.options[0];
    expect(Object.keys(option).sort()).toEqual(["items", "combinedCalories", "reason"].sort());
    const item = option.items[0];
    expect(item.source).toBe("library");
    expect(typeof item.matchedFoodId).toBe("string");
    expect(item.nutrients).toBeDefined();
    expect(item.nutrients.calories).toBeGreaterThan(0);
    expect(item.nutrients.protein).toBeDefined();
    expect(item.nutrients.fiber).toBeDefined();
    expect(item.quantity).toBe(1);
    expect(typeof item.portionDescription).toBe("string");
  });

  it("caps the response at 3 total options", async () => {
    // suggestOptions(input, 3) can return up to 5 (3 singles + 2 pairs); the
    // UI contract is 3 TOTAL rows in the sheet, enforced by the route's slice.
    // The 3-item fixture yields >3 raw options (singles + pairs), so this
    // exercises the cap for real rather than passing vacuously.
    const res = await GET(req("?mealType=Breakfast&date=2026-07-07"));
    const body = await res.json();
    expect(body.options.length).toBeLessThanOrEqual(3);
  });

  it("filters out foods disallowed by the user's diet (isFoodAllowed)", async () => {
    const { getRequestStorage } = await import("@/lib/storage/request");
    // Vegetarian profile — Chicken sandwich should never appear even though
    // it's a high-scoring Breakfast candidate.
    vi.mocked(getRequestStorage).mockResolvedValueOnce({
      getTodayNutrition: vi.fn(async () => []),
      getHealthProfile: vi.fn(async () => ({ dietPattern: "Vegetarian" }) as never),
      getFoodLibrary: vi.fn(async () => [
        {
          id: "f3", name: "Chicken sandwich", category: "Breakfast", cuisine: "Continental",
          servingSize: 200, customPortion: "1 sandwich",
          nutrients: { calories: 300, protein: 20, carbs: 30, fat: 10, fiber: 2, sugar: 3, saturatedFat: 3, iron: 2, zinc: 1, magnesium: 20, calcium: 40, b12: 0.5, vitaminD: 0, folate: 10, potassium: 150, sodium: 500 },
          frequency: "Occasional", source: "Restaurant",
        },
      ]),
      getCycleEntries: vi.fn(async () => []),
    } as never);
    const res = await GET(req("?mealType=Breakfast&date=2026-07-07"));
    const body = await res.json();
    expect(body.options).toEqual([]);
  });

  it("returns 400 on an invalid mealType", async () => {
    const res = await GET(req("?mealType=Elevenses&date=2026-07-07"));
    expect(res.status).toBe(400);
  });

  it("returns 400 when mealType is missing", async () => {
    const res = await GET(req(""));
    expect(res.status).toBe(400);
  });
});
