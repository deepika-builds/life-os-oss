import { describe, it, expect } from "vitest";
import {
  normalizeFoodName,
  findLibraryMatch,
  groupDuplicates,
} from "@/lib/library-match";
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

// ── normalizeFoodName ────────────────────────────────────────────────────

describe("normalizeFoodName", () => {
  it("lowercases and trims", () => {
    expect(normalizeFoodName("  Dal  ")).toBe("dal");
  });

  it("strips parenthesized portions", () => {
    expect(normalizeFoodName("Dal (1 katori)")).toBe("dal");
  });

  it("treats 'Dal (1 katori)' as equal to 'dal'", () => {
    expect(normalizeFoodName("Dal (1 katori)")).toBe(normalizeFoodName("dal"));
  });

  it("collapses internal whitespace", () => {
    expect(normalizeFoodName("Paneer    Butter   Masala")).toBe(
      "paneer butter masala"
    );
  });

  it("strips trailing plural s/es on tokens >= 4 chars", () => {
    expect(normalizeFoodName("Rotis")).toBe("roti");
  });

  it("keeps short/non-plural tokens untouched", () => {
    expect(normalizeFoodName("Dosa")).toBe("dosa");
    expect(normalizeFoodName("Dal")).toBe("dal");
  });

  it("handles multi-token plural stripping", () => {
    expect(normalizeFoodName("Grilled Tomatoes")).toBe("grilled tomato");
  });

  it("handles combined parens + plural + spacing", () => {
    expect(normalizeFoodName("  Rotis   (2 pieces)  ")).toBe("roti");
  });
});

// ── findLibraryMatch ─────────────────────────────────────────────────────

describe("findLibraryMatch", () => {
  it("returns null for an empty library", () => {
    expect(findLibraryMatch("Dal", [])).toBeNull();
  });

  it("finds an exact normalized match", () => {
    const library = [foodItem({ id: "a", name: "Dal (1 katori)" })];
    const match = findLibraryMatch("dal", library);
    expect(match?.id).toBe("a");
  });

  it("finds a single-token-edit fuzzy match ('panner' -> 'paneer')", () => {
    const library = [foodItem({ id: "b", name: "Paneer" })];
    const match = findLibraryMatch("panner", library);
    expect(match?.id).toBe("b");
  });

  it("does not match 'dal' against 'dal makhani' (different token count)", () => {
    const library = [foodItem({ id: "c", name: "Dal Makhani" })];
    expect(findLibraryMatch("dal", library)).toBeNull();
  });

  it("does not match wildly different names", () => {
    const library = [foodItem({ id: "d", name: "Idli" })];
    expect(findLibraryMatch("Pizza", library)).toBeNull();
  });

  it("prefers exact match over a fuzzy candidate elsewhere in the library", () => {
    const library = [
      foodItem({ id: "fuzzy", name: "Panner" }),
      foodItem({ id: "exact", name: "Paneer" }),
    ];
    const match = findLibraryMatch("Paneer", library);
    expect(match?.id).toBe("exact");
  });

  it("returns null when tokens differ by more than one edit", () => {
    const library = [foodItem({ id: "e", name: "Chicken" })];
    expect(findLibraryMatch("Kitchen", library)).toBeNull();
  });

  // Short tokens (< 5 chars) must match EXACTLY — a single edit at that
  // length is a different food, not a typo. Each pair below is Levenshtein
  // distance 1 and would false-merge without the fuzzy length floor,
  // silently attaching logs to the wrong foodItemId.
  it.each([
    ["tea", "pea"],
    ["ham", "yam"],
    ["rice", "ride"],
    ["corn", "cork"],
    ["fig", "fog"],
  ])("does NOT fuzzy-match short tokens: %s vs %s", (a, b) => {
    const library = [foodItem({ id: "short", name: b })];
    expect(findLibraryMatch(a, library)).toBeNull();
  });

  it("mixed case: fuzzy-eligible long token + exact depluralized token matches", () => {
    // "chiken" (6 chars, 1 edit from "chicken") is fuzzy-eligible;
    // "tikkas" depluralizes to "tikka", which equals "tikka" exactly.
    const library = [foodItem({ id: "mixed", name: "chicken tikkas" })];
    const match = findLibraryMatch("chiken tikka", library);
    expect(match?.id).toBe("mixed");
  });
});

// ── groupDuplicates ──────────────────────────────────────────────────────

describe("groupDuplicates", () => {
  it("returns no groups for an empty list", () => {
    expect(groupDuplicates([])).toEqual([]);
  });

  it("returns no groups when there are no duplicates", () => {
    const items = [
      { id: "1", name: "Dal", createdTime: "2024-01-01T00:00:00.000Z" },
      { id: "2", name: "Rice", createdTime: "2024-01-02T00:00:00.000Z" },
    ];
    expect(groupDuplicates(items)).toEqual([]);
  });

  it("groups exact-normalized duplicates, keeping the oldest", () => {
    const items = [
      { id: "new", name: "Dal", createdTime: "2024-03-01T00:00:00.000Z" },
      { id: "old", name: "Dal (1 katori)", createdTime: "2024-01-01T00:00:00.000Z" },
      { id: "mid", name: "dal", createdTime: "2024-02-01T00:00:00.000Z" },
    ];
    const groups = groupDuplicates(items);
    expect(groups).toHaveLength(1);
    expect(groups[0].keep.id).toBe("old");
    expect(groups[0].archive.map((i) => i.id).sort()).toEqual(["mid", "new"]);
  });

  it("does NOT group fuzzy (non-exact-normalized) matches", () => {
    const items = [
      { id: "1", name: "Paneer", createdTime: "2024-01-01T00:00:00.000Z" },
      { id: "2", name: "Panner", createdTime: "2024-01-02T00:00:00.000Z" },
    ];
    expect(groupDuplicates(items)).toEqual([]);
  });

  it("handles multiple independent duplicate groups", () => {
    const items = [
      { id: "d1", name: "Dal", createdTime: "2024-01-01T00:00:00.000Z" },
      { id: "d2", name: "Dal", createdTime: "2024-01-05T00:00:00.000Z" },
      { id: "r1", name: "Rotis", createdTime: "2024-01-02T00:00:00.000Z" },
      { id: "r2", name: "Roti (2 pieces)", createdTime: "2024-01-03T00:00:00.000Z" },
    ];
    const groups = groupDuplicates(items);
    expect(groups).toHaveLength(2);
    const dalGroup = groups.find((g) => g.keep.id === "d1")!;
    expect(dalGroup.archive.map((i) => i.id)).toEqual(["d2"]);
    const rotiGroup = groups.find((g) => g.keep.id === "r1")!;
    expect(rotiGroup.archive.map((i) => i.id)).toEqual(["r2"]);
  });
});
