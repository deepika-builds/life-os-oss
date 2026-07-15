import { describe, it, expect } from "vitest";
import { mealTypeForHour, MEAL_TYPES } from "@/lib/meal-time";

describe("mealTypeForHour", () => {
  it("matches the app's existing hour boundaries", () => {
    expect(mealTypeForHour(7)).toBe("Breakfast");
    expect(mealTypeForHour(10)).toBe("Mid Morning Snack");
    expect(mealTypeForHour(12)).toBe("Lunch");
    expect(mealTypeForHour(15)).toBe("Evening Snack");
    expect(mealTypeForHour(19)).toBe("Dinner");
    expect(mealTypeForHour(22)).toBe("Snack");
    expect(mealTypeForHour(2)).toBe("Snack");
    // deviation edges
    expect(mealTypeForHour(4)).toBe("Snack");
    expect(mealTypeForHour(5)).toBe("Breakfast");
    expect(mealTypeForHour(20)).toBe("Snack");
  });
  it("exports the full chip list in display order", () => {
    expect(MEAL_TYPES).toEqual([
      "Breakfast", "Mid Morning Snack", "Lunch", "Dinner", "Evening Snack", "Snack", "Supplement",
    ]);
  });
});
