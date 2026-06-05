import { NextRequest, NextResponse } from "next/server";
import { analyzeFood } from "@/lib/claude";
import { getRequestStorage } from "@/lib/storage/request";
import type { AnalyzeFoodRequest } from "@/lib/types";
import { analyzeFoodSchema } from "@/lib/schemas/nutrition";

export async function POST(request: NextRequest) {
  try {
    const json = await request.json().catch(() => null);
    const parsed = analyzeFoodSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }
    const body = parsed.data as unknown as AnalyzeFoodRequest;
    if (!body.text || body.text.trim().length === 0) {
      return NextResponse.json({ error: "Food description is required" }, { status: 400 });
    }
    const storage = await getRequestStorage();
    const savedFoods = await storage.getFoodLibrary();
    const items = await analyzeFood(body.text, savedFoods);
    return NextResponse.json({ items, rawInput: body.text, inputMethod: body.inputMethod ?? "Manual" });
  } catch (error) {
    console.error("Food analysis error:", error);
    return NextResponse.json({ error: "Failed to analyze food" }, { status: 500 });
  }
}
