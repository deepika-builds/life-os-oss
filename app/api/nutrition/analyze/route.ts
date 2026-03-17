import { NextRequest, NextResponse } from "next/server";
import { analyzeFood } from "@/lib/claude";
import { getFoodLibrary } from "@/lib/notion";
import type { AnalyzeFoodRequest } from "@/lib/types";

export async function POST(request: NextRequest) {
  try {
    const body: AnalyzeFoodRequest = await request.json();
    if (!body.text || body.text.trim().length === 0) {
      return NextResponse.json({ error: "Food description is required" }, { status: 400 });
    }
    const savedFoods = await getFoodLibrary();
    const items = await analyzeFood(body.text, savedFoods);
    return NextResponse.json({ items, rawInput: body.text, inputMethod: body.inputMethod ?? "Manual" });
  } catch (error) {
    console.error("Food analysis error:", error);
    return NextResponse.json({ error: "Failed to analyze food" }, { status: 500 });
  }
}
