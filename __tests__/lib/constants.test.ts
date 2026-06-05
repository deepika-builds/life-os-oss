import { describe, it, expect } from "vitest";
import {
  NUTRIENT_KEYS,
  NUTRIENT_UNITS,
  NUTRIENT_LABELS,
  emptyNutrients,
} from "@/lib/constants";

describe("NUTRIENT_KEYS", () => {
  it("contains exactly 16 keys", () => {
    expect(NUTRIENT_KEYS).toHaveLength(16);
  });

  it("includes all macronutrients", () => {
    const macros = ["calories", "protein", "carbs", "fat", "fiber", "sugar", "saturatedFat"];
    for (const macro of macros) {
      expect(NUTRIENT_KEYS).toContain(macro);
    }
  });

  it("includes all tracked micronutrients", () => {
    const micros = ["iron", "zinc", "magnesium", "calcium", "b12", "vitaminD", "folate", "potassium", "sodium"];
    for (const micro of micros) {
      expect(NUTRIENT_KEYS).toContain(micro);
    }
  });

  it("has no duplicate keys", () => {
    expect(new Set(NUTRIENT_KEYS).size).toBe(NUTRIENT_KEYS.length);
  });
});

describe("NUTRIENT_UNITS", () => {
  it("has a unit for every nutrient key", () => {
    for (const key of NUTRIENT_KEYS) {
      expect(NUTRIENT_UNITS[key]).toBeTruthy();
    }
  });

  it("uses kcal for calories", () => {
    expect(NUTRIENT_UNITS.calories).toBe("kcal");
  });

  it("uses grams for macros", () => {
    expect(NUTRIENT_UNITS.protein).toBe("g");
    expect(NUTRIENT_UNITS.carbs).toBe("g");
    expect(NUTRIENT_UNITS.fat).toBe("g");
    expect(NUTRIENT_UNITS.fiber).toBe("g");
    expect(NUTRIENT_UNITS.saturatedFat).toBe("g");
  });

  it("uses mg for mineral micros", () => {
    expect(NUTRIENT_UNITS.iron).toBe("mg");
    expect(NUTRIENT_UNITS.zinc).toBe("mg");
    expect(NUTRIENT_UNITS.magnesium).toBe("mg");
    expect(NUTRIENT_UNITS.calcium).toBe("mg");
    expect(NUTRIENT_UNITS.potassium).toBe("mg");
    expect(NUTRIENT_UNITS.sodium).toBe("mg");
  });

  it("uses mcg for B12 and folate", () => {
    expect(NUTRIENT_UNITS.b12).toBe("mcg");
    expect(NUTRIENT_UNITS.folate).toBe("mcg");
  });

  it("uses IU for Vitamin D", () => {
    expect(NUTRIENT_UNITS.vitaminD).toBe("IU");
  });
});

describe("NUTRIENT_LABELS", () => {
  it("has a label for every nutrient key", () => {
    for (const key of NUTRIENT_KEYS) {
      expect(NUTRIENT_LABELS[key]).toBeTruthy();
    }
  });

  it("maps basic keys to their human-readable names", () => {
    expect(NUTRIENT_LABELS.calories).toBe("Calories");
    expect(NUTRIENT_LABELS.protein).toBe("Protein");
    expect(NUTRIENT_LABELS.carbs).toBe("Carbs");
    expect(NUTRIENT_LABELS.fat).toBe("Fat");
  });

  it("maps b12 to Vitamin B12", () => {
    expect(NUTRIENT_LABELS.b12).toBe("Vitamin B12");
  });

  it("maps saturatedFat to Sat. Fat", () => {
    expect(NUTRIENT_LABELS.saturatedFat).toBe("Sat. Fat");
  });
});

describe("emptyNutrients", () => {
  it("returns an object where every key is 0", () => {
    const empty = emptyNutrients();
    for (const key of NUTRIENT_KEYS) {
      expect(empty[key]).toBe(0);
    }
  });

  it("has exactly as many keys as NUTRIENT_KEYS", () => {
    expect(Object.keys(emptyNutrients())).toHaveLength(NUTRIENT_KEYS.length);
  });

  it("returns a fresh object on every call (mutations do not bleed)", () => {
    const a = emptyNutrients();
    const b = emptyNutrients();
    a.calories = 999;
    expect(b.calories).toBe(0);
  });
});
