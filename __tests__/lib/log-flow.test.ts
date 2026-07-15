import { describe, it, expect } from "vitest";
import {
  analyzedToLogItem, buildLogRequest, partitionParsed, resolveMealType, undoSummary,
} from "@/lib/log-flow";
import type { AnalyzedFood } from "@/lib/types";

const food = (over: Partial<AnalyzedFood> = {}): AnalyzedFood => ({
  name: "Poha", quantity: 1, portionDescription: "1 katori", servingSize: 150,
  nutrients: {
    calories: 180, protein: 4, carbs: 30, fat: 5, fiber: 2, sugar: 1, saturatedFat: 0.8,
    iron: 1, zinc: 0.5, magnesium: 20, calcium: 15, b12: 0, vitaminD: 0, folate: 12,
    potassium: 120, sodium: 300,
  },
  confidence: "high", source: "index", ...over,
});

describe("analyzedToLogItem", () => {
  it("maps the AnalyzedFood shape onto LogMealRequest items", () => {
    const item = analyzedToLogItem(food({ matchedFoodId: "lib9" }), false);
    expect(item).toMatchObject({
      foodItemId: "lib9", name: "Poha", quantity: 1,
      portionDescription: "1 katori", servingSize: 150, saveToLibrary: false,
    });
    expect(item.nutrients.calories).toBe(180);
  });
  it("defaults saveToLibrary true for non-library estimates without a match", () => {
    const item = analyzedToLogItem(food({ source: "estimate", matchedFoodId: undefined }), true);
    expect(item.saveToLibrary).toBe(true);
    expect(item.foodItemId).toBeUndefined();
  });
});

describe("buildLogRequest", () => {
  it("assembles a valid LogMealRequest", () => {
    const req = buildLogRequest("2026-06-12", "Breakfast", "Quick Log", [food()], [false]);
    expect(req.date).toBe("2026-06-12");
    expect(req.mealType).toBe("Breakfast");
    expect(req.inputMethod).toBe("Quick Log");
    expect(req.items).toHaveLength(1);
  });
  it("zips saveFlags positionally and tolerates missing flags", () => {
    const req = buildLogRequest("2026-06-12", "Lunch", "Manual", [food(), food({ name: "Curd" })], [true]);
    expect(req.items[0].saveToLibrary).toBe(true);
    expect(req.items[1].saveToLibrary).toBe(false);
  });
});

describe("resolveMealType", () => {
  it("an explicit override wins over ctx's current meal type", () => {
    expect(resolveMealType("Dinner", { mealType: "Breakfast" })).toBe("Breakfast");
  });
  it("falls back to ctx's meal type when no override is passed (regression pin)", () => {
    expect(resolveMealType("Dinner", undefined)).toBe("Dinner");
  });
  it("falls back to ctx's meal type when overrides is present but mealType is unset", () => {
    expect(resolveMealType("Lunch", {})).toBe("Lunch");
  });
});

describe("partitionParsed", () => {
  it("splits parse results into matched (instant-loggable) and unmatched", () => {
    const matches = new Map<string, AnalyzedFood[]>([
      ["poha", [food()]],
      ["unicorn salad", []],
    ]);
    const { matched, unmatched } = partitionParsed(
      [{ food: "poha", qty: 2 }, { food: "unicorn salad", qty: 1 }],
      matches
    );
    expect(matched).toHaveLength(1);
    expect(matched[0].name).toBe("Poha");
    expect(matched[0].quantity).toBe(2);
    expect(matched[0].nutrients.calories).toBeCloseTo(360, 0); // scaled by qty per app convention
    expect(matched[0].servingSize).toBe(300);
    expect(unmatched).toEqual([{ food: "unicorn salad", qty: 1 }]);
  });
  it("scales fractional qty correctly (1.5 × 150g/180kcal)", () => {
    const matches = new Map<string, AnalyzedFood[]>([["poha", [food()]]]);
    const { matched } = partitionParsed([{ food: "poha", qty: 1.5 }], matches);
    expect(matched).toHaveLength(1);
    expect(matched[0].servingSize).toBe(225);
    expect(matched[0].nutrients.calories).toBeCloseTo(270, 0);
  });
  it("only library/index sources are instant-loggable; estimates go to review", () => {
    const matches = new Map<string, AnalyzedFood[]>([
      ["mystery pie", [food({ source: "estimate", name: "Mystery pie" })]],
    ]);
    const { matched, unmatched } = partitionParsed([{ food: "mystery pie", qty: 1 }], matches);
    expect(matched).toHaveLength(0);
    expect(unmatched).toEqual([{ food: "mystery pie", qty: 1 }]);
  });
});

describe("undoSummary", () => {
  it("describes a single item", () => {
    expect(undoSummary([food()])).toEqual({ title: "Poha logged", sub: "180 kcal · 4g protein" });
  });
  it("describes multi-item logs", () => {
    const s = undoSummary([food(), food({ name: "Curd", nutrients: { ...food().nutrients, calories: 90, protein: 3 } })]);
    expect(s.title).toBe("2 items logged");
    expect(s.sub).toBe("270 kcal · 7g protein");
  });
});
