import { describe, it, expect } from "vitest";
import { scaleNutrients } from "@/lib/nutrition";

describe("scaleNutrients", () => {
  it("scales every nutrient by the factor from the SAME base", () => {
    const base = { calories: 200, protein: 10 } as never;
    const half = scaleNutrients(base, 0.5);
    expect((half as never as Record<string, number>).calories).toBe(100);
    // Re-applying 0.5 to the BASE (not the result) is the contract callers rely on.
    expect(scaleNutrients(base, 0.5)).toEqual(half);
  });
});
