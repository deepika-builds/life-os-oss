import { NextRequest, NextResponse } from "next/server";
import { getRequestStorage } from "@/lib/storage/request";
import { computeDailyTotals } from "@/lib/nutrition";
import { localDateString } from "@/lib/date";

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const date = searchParams.get("date") ?? localDateString();
    const storage = await getRequestStorage();
    const [meals, profile] = await Promise.all([
      storage.getTodayNutrition(date), storage.getHealthProfile(),
    ]);
    const result = computeDailyTotals(date, meals, profile);
    return NextResponse.json(result);
  } catch (error) {
    console.error("Today nutrition error:", error);
    return NextResponse.json({ error: "Failed to fetch today's nutrition" }, { status: 500 });
  }
}
