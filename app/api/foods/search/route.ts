import { NextRequest, NextResponse } from "next/server";
import { getRequestStorage } from "@/lib/storage/request";
import { searchFoods } from "@/lib/search";
import type { AnalyzedFood } from "@/lib/types";

export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams.get("q");

  if (!q || q.trim().length === 0) {
    return NextResponse.json([]);
  }

  const query = q.trim().toLowerCase();

  try {
    // Search user's food library first
    const storage = await getRequestStorage();
    const savedFoods = await storage.getFoodLibrary();
    const libraryMatches: AnalyzedFood[] = savedFoods
      .filter((f) => f.name.toLowerCase().includes(query))
      .map((f) => ({
        name: f.name,
        quantity: 1,
        portionDescription: f.customPortion,
        servingSize: f.servingSize,
        nutrients: f.nutrients,
        confidence: "high" as const,
        matchedFoodId: f.id,
      }));

    // Always call Claude for additional estimates
    let claudeResults: AnalyzedFood[] = [];
    try {
      claudeResults = await searchFoods(q.trim());
      // Filter out Claude results that duplicate library matches
      const savedNames = new Set(libraryMatches.map((m) => m.name.toLowerCase()));
      claudeResults = claudeResults.filter(
        (r) => !savedNames.has(r.name.toLowerCase())
      );
    } catch (err) {
      console.error("Claude search failed:", err);
      // Return library matches even if Claude fails
    }

    return NextResponse.json([...libraryMatches, ...claudeResults]);
  } catch (error) {
    console.error("Food search error:", error);
    return NextResponse.json(
      { error: "Failed to search foods" },
      { status: 500 }
    );
  }
}
