import { describe, it, expect } from "vitest";
import { comboFromLogs } from "@/lib/combos";
import { emptyNutrients } from "@/lib/constants";
import type { DailyNutritionLog } from "@/lib/types";

function log(overrides: Partial<DailyNutritionLog> = {}): DailyNutritionLog {
  return {
    id: "l1", date: "2026-07-13", name: "Idli Sambar", mealType: "Breakfast",
    inputMethod: "Voice",
    nutrients: { ...emptyNutrients(), calories: 220, protein: 8 },
    ...overrides,
  };
}

describe("comboFromLogs", () => {
  it("freezes each log as a one-serving snapshot", () => {
    const items = comboFromLogs([log(), log({ id: "l2", name: "Filter Coffee", nutrients: { ...emptyNutrients(), calories: 60 } })]);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      name: "Idli Sambar", quantity: 1, portionDescription: "",
      servingSize: 1, confidence: "high",
    });
    expect(items[0].nutrients.calories).toBe(220);
    expect(items[1].nutrients.calories).toBe(60);
  });
  it("falls back to the meal type when a log has no name", () => {
    const items = comboFromLogs([log({ name: undefined }), log({ id: "l2", name: "   " })]);
    expect(items[0].name).toBe("Breakfast");
    expect(items[1].name).toBe("Breakfast");
  });
  it("does not share nutrient object references with the input", () => {
    const src = log();
    const items = comboFromLogs([src]);
    expect(items[0].nutrients).not.toBe(src.nutrients);
    expect(items[0].nutrients).toEqual(src.nutrients);
  });
  it("returns [] for no logs", () => {
    expect(comboFromLogs([])).toEqual([]);
  });
});
