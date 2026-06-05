import { NextRequest, NextResponse } from "next/server";
import { getFoodLibrary, createFoodItem } from "@/lib/notion";
import { createFoodSchema } from "@/lib/schemas/nutrition";
import type { FoodItem } from "@/lib/types";

export async function GET() {
  try {
    const foods = await getFoodLibrary();
    return NextResponse.json(foods);
  } catch (error) {
    console.error("Food library error:", error);
    return NextResponse.json({ error: "Failed to fetch foods" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const json = await request.json().catch(() => null);
    const parsed = createFoodSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }
    const id = await createFoodItem(parsed.data as unknown as Omit<FoodItem, "id">);
    return NextResponse.json({ id });
  } catch (error) {
    console.error("Create food error:", error);
    return NextResponse.json({ error: "Failed to create food" }, { status: 500 });
  }
}
