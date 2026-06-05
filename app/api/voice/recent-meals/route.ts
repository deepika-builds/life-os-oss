import { NextRequest, NextResponse } from "next/server";
import { getRequestStorage } from "@/lib/storage/request";
import { sumNutrients } from "@/lib/nutrition";
import { localDateString } from "@/lib/date";

// Returns last N days of meals (default 3, max 7) grouped by date.
export async function GET(request: NextRequest) {
  try {
    const days = Math.min(7, Math.max(1, Number(request.nextUrl.searchParams.get("days") ?? "3")));
    const today = new Date();
    const end = localDateString(today);
    const startDate = new Date(today);
    startDate.setDate(today.getDate() - (days - 1));
    const start = localDateString(startDate);

    const storage = await getRequestStorage();
    const meals = await storage.getNutritionRange(start, end);

    const byDate: Record<string, typeof meals> = {};
    for (const m of meals) {
      (byDate[m.date] ??= []).push(m);
    }

    const dayBreakdown = Object.entries(byDate)
      .sort(([a], [b]) => (a < b ? 1 : -1))
      .map(([date, list]) => {
        const totals = sumNutrients(list.map((m) => m.nutrients));
        return {
          date,
          total_calories: Math.round(totals.calories),
          total_protein_g: Math.round(totals.protein),
          total_fat_g: Math.round(totals.fat),
          meals: list.map((m) => ({
            meal_type: m.mealType,
            name: m.name || "(unnamed)",
            calories: Math.round(m.nutrients.calories),
            protein_g: Math.round(m.nutrients.protein),
          })),
        };
      });

    return NextResponse.json({ days, breakdown: dayBreakdown });
  } catch (error) {
    console.error("recent-meals error:", error);
    return NextResponse.json({ error: "Failed to fetch recent meals" }, { status: 500 });
  }
}
