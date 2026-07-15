import { describe, it, expect } from "vitest";
import { mapOffProduct, type OffProduct } from "@/lib/off";

function product(overrides: Partial<OffProduct> = {}): OffProduct {
  return {
    product_name: "Peanut Butter",
    brands: "Pintola, Some Distributor",
    serving_quantity: 30,
    serving_size: "30 g",
    nutriments: {
      "energy-kcal_100g": 600,
      proteins_100g: 25,
      carbohydrates_100g: 20,
      fat_100g: 50,
      fiber_100g: 6,
      sugars_100g: 8,
      "saturated-fat_100g": 10,
      sodium_100g: 0.4,
    },
    ...overrides,
  };
}

describe("mapOffProduct", () => {
  it("maps a full product scaled to its serving", () => {
    const f = mapOffProduct(product());
    expect(f).not.toBeNull();
    expect(f!.name).toBe("Peanut Butter (Pintola)");
    expect(f!.servingSize).toBe(30);
    expect(f!.nutrients.calories).toBe(180); // 600 × 0.3
    expect(f!.nutrients.protein).toBe(7.5);
    expect(f!.nutrients.sodium).toBe(120); // 0.4 g × 0.3 → mg
    expect(f!.portionDescription).toBe("30 g");
    expect(f!.source).toBe("barcode");
    expect(f!.confidence).toBe("high");
  });

  it("falls back to kJ when kcal is missing", () => {
    const f = mapOffProduct(
      product({ nutriments: { energy_100g: 2510, proteins_100g: 25 } })
    );
    expect(f!.nutrients.calories).toBe(180); // 2510 kJ ≈ 600 kcal × 0.3
  });

  it("defaults to per-100g when no serving info exists", () => {
    const f = mapOffProduct(
      product({ serving_quantity: undefined, serving_size: undefined })
    );
    expect(f!.servingSize).toBe(100);
    expect(f!.portionDescription).toBe("per 100g");
    expect(f!.nutrients.calories).toBe(600);
  });

  it("parses serving grams out of the serving_size string", () => {
    const f = mapOffProduct(
      product({ serving_quantity: undefined, serving_size: "2 biscuits (25g)" })
    );
    expect(f!.servingSize).toBe(25);
  });

  it("missing macros become 0, not NaN", () => {
    const f = mapOffProduct(product({ nutriments: { "energy-kcal_100g": 100 } }));
    expect(f!.nutrients.protein).toBe(0);
    expect(Number.isNaN(f!.nutrients.fat)).toBe(false);
  });

  it("returns null for unusable entries", () => {
    expect(mapOffProduct(product({ product_name: "" }))).toBeNull();
    expect(mapOffProduct(product({ nutriments: {} }))).toBeNull();
    expect(mapOffProduct({} as OffProduct)).toBeNull();
  });

  it("does not double the brand when the name already contains it", () => {
    const f = mapOffProduct(product({ product_name: "Pintola Peanut Butter" }));
    expect(f!.name).toBe("Pintola Peanut Butter");
  });

  it("ignores a non-positive serving_quantity instead of zeroing the food", () => {
    // 0 falls through to the serving_size string…
    const viaString = mapOffProduct(product({ serving_quantity: 0 }));
    expect(viaString!.servingSize).toBe(30);
    expect(viaString!.nutrients.calories).toBe(180);
    // …and "0" with no usable string falls back to per-100g.
    const via100 = mapOffProduct(
      product({ serving_quantity: "0", serving_size: undefined })
    );
    expect(via100!.servingSize).toBe(100);
    expect(via100!.nutrients.calories).toBe(600);
  });

  it("prefers parsed grams when serving_quantity looks like a count", () => {
    const f = mapOffProduct(
      product({ serving_quantity: 2, serving_size: "2 biscuits (25 g)" })
    );
    expect(f!.servingSize).toBe(25);
  });

  it("derives sodium from salt when sodium_100g is missing", () => {
    const f = mapOffProduct(
      product({ nutriments: { "energy-kcal_100g": 100, salt_100g: 1 } })
    );
    // 1 g salt / 2.5 = 0.4 g sodium × 0.3 (30 g serving) → 120 mg
    expect(f!.nutrients.sodium).toBe(120);
  });

  it("maps minerals from OFF grams to mg", () => {
    const f = mapOffProduct(
      product({
        serving_quantity: undefined,
        serving_size: undefined,
        nutriments: {
          "energy-kcal_100g": 100,
          iron_100g: 0.0042,
          calcium_100g: 0.12,
          potassium_100g: 0.3,
          magnesium_100g: 0.05,
        },
      })
    );
    expect(f!.nutrients.iron).toBe(4.2);
    expect(f!.nutrients.calcium).toBe(120);
    expect(f!.nutrients.potassium).toBe(300);
    expect(f!.nutrients.magnesium).toBe(50);
  });
});
