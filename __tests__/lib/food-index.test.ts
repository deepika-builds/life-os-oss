import { describe, it, expect } from "vitest";
import path from "node:path";
import { loadFoodIndex, searchFoodIndex, indexEntryToAnalyzedFood } from "@/lib/food-index";

const FIXTURE = path.resolve(__dirname, "../fixtures/food-index.json");

describe("food index search", () => {
  it("finds by exact-ish name", () => {
    const idx = loadFoodIndex(FIXTURE);
    const hits = searchFoodIndex(idx, "paneer bhurji", 5);
    expect(hits[0]?.name).toBe("Paneer bhurji");
  });

  it("finds via alias (dahi → curd)", () => {
    const idx = loadFoodIndex(FIXTURE);
    const hits = searchFoodIndex(idx, "dahi", 5);
    expect(hits[0]?.name).toBe("Curd (plain)");
  });

  it("tolerates typos (fuzzy)", () => {
    const idx = loadFoodIndex(FIXTURE);
    const hits = searchFoodIndex(idx, "panner burji", 5);
    expect(hits[0]?.name).toBe("Paneer bhurji");
  });

  it("returns [] for a missing index file instead of throwing", () => {
    const idx = loadFoodIndex("/nope/missing.json");
    expect(searchFoodIndex(idx, "anything", 5)).toEqual([]);
  });
});

describe("AND-first ranking", () => {
  it("'masala dosa' includes Masala dosa and excludes Plain dosa", () => {
    const idx = loadFoodIndex(FIXTURE);
    const hits = searchFoodIndex(idx, "masala dosa", 6);
    const names = hits.map((h) => h.name);
    expect(names).toContain("Masala dosa");
    expect(names).not.toContain("Plain dosa");
  });

  it("single word 'dosa' returns both Masala dosa and Plain dosa", () => {
    const idx = loadFoodIndex(FIXTURE);
    const hits = searchFoodIndex(idx, "dosa", 6);
    const names = hits.map((h) => h.name);
    expect(names).toContain("Masala dosa");
    expect(names).toContain("Plain dosa");
  });

  it("'coconut water' → Coconut water is first result", () => {
    const idx = loadFoodIndex(FIXTURE);
    const hits = searchFoodIndex(idx, "coconut water", 6);
    expect(hits[0]?.name).toBe("Coconut water");
  });

  it("alias 'nariyal pani' → Coconut water is first result", () => {
    const idx = loadFoodIndex(FIXTURE);
    const hits = searchFoodIndex(idx, "nariyal pani", 6);
    expect(hits[0]?.name).toBe("Coconut water");
  });

  it("fuzzy 'panner burji' still resolves via AND (existing typo test via AND)", () => {
    const idx = loadFoodIndex(FIXTURE);
    const hits = searchFoodIndex(idx, "panner burji", 5);
    expect(hits[0]?.name).toBe("Paneer bhurji");
  });
});

describe("distinctive-term fallback", () => {
  it("'coconut milkshake' → result[0] is a milkshake (rare alias term wins), not Coconut water", () => {
    const idx = loadFoodIndex(FIXTURE);
    const results = searchFoodIndex(idx, "coconut milkshake", 6);
    // No entry has both "coconut" and "milkshake" → OR fallback fires.
    // "milkshake" only matches the lower-weighted aliases of the shakes (low raw score),
    // while short-named "Coconut water" wins BM25 length-norm on the common "coconut".
    // OLD (raw-score) leads "Coconut water"; NEW (rarity: df milkshake=2 < coconut=3) leads a shake.
    expect(results[0]?.name).toMatch(/shake/i);
    expect(results[0]?.name).not.toBe("Coconut water");
  });
});

describe("indexEntryToAnalyzedFood", () => {
  it("scales nutrients by the serving and tags the source", () => {
    const idx = loadFoodIndex(FIXTURE);
    const entry = searchFoodIndex(idx, "paneer bhurji", 1)[0]!;
    const a = indexEntryToAnalyzedFood(entry, 1);
    expect(a.source).toBe("index");
    expect(a.confidence).toBe("high");
    expect(a.portionDescription).toBe("1 katori");
    // servingSize = grams * quantity = 120 * 1
    expect(a.servingSize).toBe(120);
    expect(a.nutrients.calories).toBeCloseTo(180 * 1.2, 0);
    expect(a.nutrients.protein).toBeCloseTo(11 * 1.2, 1);
  });

  it("defaults to 100g when the entry has no servings", () => {
    const idx = loadFoodIndex(FIXTURE);
    const entry = searchFoodIndex(idx, "banana", 1)[0]!;
    const a = indexEntryToAnalyzedFood(entry, 1);
    expect(a.servingSize).toBe(100);
    expect(a.portionDescription).toBe("100 g");
    expect(a.nutrients.calories).toBeCloseTo(89, 0);
  });

  it("quantity=2 doubles calories and servingSize vs quantity=1", () => {
    const idx = loadFoodIndex(FIXTURE);
    const entry = searchFoodIndex(idx, "paneer bhurji", 1)[0]!;
    const a1 = indexEntryToAnalyzedFood(entry, 1);
    const a2 = indexEntryToAnalyzedFood(entry, 2);
    // nutrients are total for the line item — 2 servings → 2× calories
    expect(a2.nutrients.calories).toBeCloseTo(a1.nutrients.calories * 2, 0);
    expect(a2.quantity).toBe(2);
    // servingSize tracks total grams: 120 * 2 = 240
    expect(a2.servingSize).toBe(240);
  });
});
