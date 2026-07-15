import { describe, it, expect, vi } from "vitest";
import path from "node:path";

vi.mock("@/lib/storage/request", () => ({
  getRequestStorage: vi.fn(async () => ({
    getFoodLibrary: vi.fn(async () => [
      {
        id: "lib1", name: "Paneer bhurji (mine)", category: "Dinner", cuisine: "North Indian",
        servingSize: 150, customPortion: "1 bowl",
        nutrients: { calories: 200, protein: 14, carbs: 6, fat: 13, fiber: 1, sugar: 2, saturatedFat: 7, iron: 1, zinc: 1, magnesium: 20, calcium: 300, b12: 0.3, vitaminD: 10, folate: 20, potassium: 160, sodium: 300 },
        frequency: "Regular", source: "Home-cooked",
      },
    ]),
  })),
}));

// point the index loader at the fixture
vi.mock("@/lib/food-index", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/food-index")>();
  const fixture = path.resolve(__dirname, "../fixtures/food-index.json");
  return { ...mod, loadFoodIndex: () => mod.loadFoodIndex(fixture) };
});

import { GET } from "@/app/api/foods/search/route";
import { NextRequest } from "next/server";

const req = (q: string) => new NextRequest(`http://test/api/foods/search?q=${encodeURIComponent(q)}`);

// Search is a pure library + index lookup: no LLM in the hot path. Free-text
// foods absent from the index are handled by the explicit "Log '<query>'"
// AI-estimate action in the log sheet, not by this route.
describe("GET /api/foods/search", () => {
  it("returns library first, then index, tagged by source", async () => {
    const res = await GET(req("paneer"));
    const items = await res.json();
    expect(items[0].source).toBe("library");
    expect(items[0].name).toBe("Paneer bhurji (mine)");
    expect(items.some((i: { source: string }) => i.source === "index")).toBe(true);
  });

  it("dedupes an index entry that collides with a library entry by name", async () => {
    // The fixture has an index "Paneer bhurji"; the library has "Paneer bhurji (mine)".
    // Distinct names both survive, but no index row may duplicate a library name.
    const res = await GET(req("paneer bhurji"));
    const items = (await res.json()) as { name: string; source: string }[];
    const names = items.map((i) => i.name.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
    const libNames = new Set(
      items.filter((i) => i.source === "library").map((i) => i.name.toLowerCase())
    );
    expect(items.filter((i) => i.source === "index" && libNames.has(i.name.toLowerCase()))).toHaveLength(0);
  });

  it("returns only library + index rows — never an estimate row", async () => {
    const res = await GET(req("coconut"));
    const items = (await res.json()) as { source: string }[];
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((i) => i.source === "library" || i.source === "index")).toBe(true);
  });

  it("returns [] for an empty query", async () => {
    const res = await GET(req(" "));
    expect(await res.json()).toEqual([]);
  });
});
