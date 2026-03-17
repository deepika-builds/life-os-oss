import { NextRequest, NextResponse } from "next/server";
import { getFoodLibrary, createFoodItem } from "@/lib/notion";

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
    const body = await request.json();
    const id = await createFoodItem(body);
    return NextResponse.json({ id });
  } catch (error) {
    console.error("Create food error:", error);
    return NextResponse.json({ error: "Failed to create food" }, { status: 500 });
  }
}
