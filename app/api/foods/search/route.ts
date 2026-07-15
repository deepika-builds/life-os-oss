import { NextRequest, NextResponse } from "next/server";
import { getRequestStorage } from "@/lib/storage/request";
import { loadFoodIndex, searchFoodIndex, indexEntryToAnalyzedFood } from "@/lib/food-index";
import { searchLibrary } from "@/lib/library-search";
import type { AnalyzedFood } from "@/lib/types";

export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams.get("q");
  if (!q || q.trim().length === 0) return NextResponse.json([]);
  const query = q.trim().toLowerCase();

  try {
    // 1. user's library — always wins
    const storage = await getRequestStorage();
    const savedFoods = await storage.getFoodLibrary();
    const libraryMatches: AnalyzedFood[] = searchLibrary(savedFoods, query, 6)
      .map((f) => ({
        name: f.name,
        quantity: 1,
        portionDescription: f.customPortion,
        servingSize: f.servingSize,
        nutrients: f.nutrients,
        confidence: "high" as const,
        matchedFoodId: f.id,
        source: "library" as const,
      }));

    // 2. bundled index — fuzzy + aliases, no model
    const seen = new Set(libraryMatches.map((m) => m.name.toLowerCase()));
    const indexMatches = searchFoodIndex(loadFoodIndex(), query, 6)
      .map((e) => indexEntryToAnalyzedFood(e))
      .filter((e) => !seen.has(e.name.toLowerCase()));

    // Pure library + index. Free-text foods not in the index are handled by the
    // explicit "Log '<query>'" AI-estimate action in the log sheet, not here —
    // search stays fast and per-keystroke, with no LLM in the hot path.
    return NextResponse.json([...libraryMatches, ...indexMatches]);
  } catch (error) {
    console.error("Food search error:", error);
    return NextResponse.json({ error: "Failed to search foods" }, { status: 500 });
  }
}
