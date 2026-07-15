import { describe, it, expect } from "vitest";
// vitest imports .mjs fine — the build script shares this exact module
import { normalizeIndbRow, deriveServingGrams } from "../../scripts/food-index/normalize.mjs";

// Synthetic row — numeric values are NOT verbatim INDB data.
// energy_kcal and unit_serving_energy_kcal are chosen so serving grams pins to 250:
//   round(50 / 20 * 100) = 250
const row = {
  food_code: "ASC001",
  food_name: "Test chai (synthetic)",
  energy_kcal: 20,
  carb_g: 3.0, protein_g: 0.39, fat_g: 0.53, freesugar_g: 3.0, fibre_g: 0,
  sfa_mg: 321.5, calcium_mg: 14.2, magnesium_mg: 16.39, sodium_mg: 3.12,
  potassium_mg: 13.95, iron_mg: 0.02, zinc_mg: 0.04, folate_ug: 0.86,
  vitd2_ug: 0, vitd3_ug: 0.1,
  servings_unit: "tea cup",
  unit_serving_energy_kcal: 50,
};

describe("normalizeIndbRow", () => {
  const f = normalizeIndbRow(row)!;

  it("maps identity and macros (per 100g)", () => {
    expect(f.id).toBe("indb:ASC001");
    expect(f.name).toBe("Test chai (synthetic)");
    expect(f.per100g.calories).toBeCloseTo(20, 1);
    expect(f.per100g.carbs).toBeCloseTo(3.0, 1);
    expect(f.per100g.sugar).toBeCloseTo(3.0, 1);
  });

  it("converts units: sfa mg→g, vitD µg→IU, missing B12→0", () => {
    expect(f.per100g.saturatedFat).toBeCloseTo(0.3215, 3);
    expect(f.per100g.vitaminD).toBeCloseTo(0.1 * 40, 2);
    expect(f.per100g.b12).toBe(0);
  });

  it("derives the serving from the unit_serving energy ratio", () => {
    expect(f.servings).toHaveLength(1);
    expect(f.servings[0].unit).toBe("tea cup");
    expect(f.servings[0].grams).toBe(250);
  });

  it("rejects rows without a name or code", () => {
    expect(normalizeIndbRow({ ...row, food_name: "" })).toBeNull();
    expect(normalizeIndbRow({ ...row, food_code: undefined })).toBeNull();
  });
});

describe("deriveServingGrams", () => {
  it("falls back to 100g when per-100 energy is ~0", () => {
    expect(deriveServingGrams(0, 50)).toBe(100);
    expect(deriveServingGrams(0.005, 50)).toBe(100);
  });
  it("falls back to 100g when serving energy is 0 (blank cell guard)", () => {
    expect(deriveServingGrams(200, 0)).toBe(100);
  });
  it("computes the ratio otherwise", () => {
    expect(deriveServingGrams(200, 300)).toBe(150);
  });
});
