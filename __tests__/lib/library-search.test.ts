import { describe, it, expect } from "vitest";
import { searchLibrary } from "@/lib/library-search";
import { emptyNutrients } from "@/lib/constants";
import type { FoodItem } from "@/lib/types";

// ── Fixtures ──────────────────────────────────────────────────────────────

function foodItem(overrides: Partial<FoodItem> = {}): FoodItem {
  return {
    id: "food-1",
    name: "Dal",
    category: "Lunch",
    cuisine: "North Indian",
    servingSize: 200,
    customPortion: "1 katori",
    nutrients: emptyNutrients(),
    frequency: "Regular",
    source: "Home-cooked",
    ...overrides,
  };
}

const library: FoodItem[] = [
  foodItem({ id: "paneer-1", name: "Paneer bhurji" }),
  foodItem({ id: "butter-chicken-1", name: "Butter chicken" }),
  foodItem({ id: "dal-1", name: "Dal" }),
  foodItem({ id: "dosa-1", name: "Masala dosa" }),
];

describe("searchLibrary", () => {
  it("matches a typo via fuzzy search", () => {
    const results = searchLibrary(library, "panner");
    expect(results.some((r) => r.name === "Paneer bhurji")).toBe(true);
  });

  it("matches a prefix", () => {
    const results = searchLibrary(library, "but");
    expect(results.some((r) => r.name === "Butter chicken")).toBe(true);
  });

  it("ranks an exact normalized match first", () => {
    const results = searchLibrary(library, "dal");
    expect(results[0]?.name).toBe("Dal");
  });

  it("returns [] when nothing matches", () => {
    const results = searchLibrary(library, "xyzzyqqq");
    expect(results).toEqual([]);
  });

  it("returns [] for an empty/whitespace query", () => {
    expect(searchLibrary(library, "")).toEqual([]);
    expect(searchLibrary(library, "   ")).toEqual([]);
  });

  it("returns [] for an empty library", () => {
    expect(searchLibrary([], "dal")).toEqual([]);
  });

  it("respects the limit parameter", () => {
    const bigLibrary: FoodItem[] = Array.from({ length: 10 }, (_, i) =>
      foodItem({ id: `rice-${i}`, name: `Rice dish ${i}` })
    );
    const results = searchLibrary(bigLibrary, "rice", 3);
    expect(results).toHaveLength(3);
  });

  it("stays fast over a larger library (perf regression guard)", () => {
    const bigLibrary: FoodItem[] = Array.from({ length: 500 }, (_, i) =>
      foodItem({ id: `food-${i}`, name: `Synthetic food item number ${i}` })
    );
    const start = performance.now();
    searchLibrary(bigLibrary, "synthetic food");
    const elapsed = performance.now() - start;
    // Measured well under 10ms locally for 500 rows; bound set generously
    // (~5x) so this doesn't flake under CI load while still catching a real
    // regression (e.g. accidentally rebuilding the index per-item).
    expect(elapsed).toBeLessThan(50);
  });
});
