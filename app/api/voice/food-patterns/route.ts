import { NextRequest, NextResponse } from "next/server";
import { getRequestStorage } from "@/lib/storage/request";
import { localDateString } from "@/lib/date";

// Reads the last N days of meals and surfaces patterns the agent can use to
// match the user's actual preferences (vs library options the agent invents).
export async function GET(request: NextRequest) {
  try {
    const days = Math.min(30, Math.max(7, Number(request.nextUrl.searchParams.get("days") ?? "14")));
    const today = new Date();
    const end = localDateString(today);
    const startDate = new Date(today);
    startDate.setDate(today.getDate() - (days - 1));
    const start = localDateString(startDate);

    const storage = await getRequestStorage();
    const meals = await storage.getNutritionRange(start, end);
    if (meals.length === 0) {
      return NextResponse.json({ days, sample_size: 0, message: "No meals logged in this window" });
    }

    // Frequency by meal name (normalised — strip portion notes in parens, lowercase)
    const freq = new Map<string, { count: number; rawName: string; mealTypes: Set<string>; avgCal: number }>();
    for (const m of meals) {
      const raw = m.name || "(unnamed)";
      const key = raw.toLowerCase().replace(/\s*\(.*?\)\s*/g, "").trim();
      const cur = freq.get(key);
      if (cur) {
        cur.count += 1;
        cur.mealTypes.add(m.mealType);
        cur.avgCal = (cur.avgCal * (cur.count - 1) + m.nutrients.calories) / cur.count;
      } else {
        freq.set(key, {
          count: 1,
          rawName: raw,
          mealTypes: new Set([m.mealType]),
          avgCal: m.nutrients.calories,
        });
      }
    }

    const topFoods = Array.from(freq.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 12)
      .map((f) => ({
        name: f.rawName,
        eaten_n_times: f.count,
        usual_meal_type: Array.from(f.mealTypes)[0],
        avg_calories: Math.round(f.avgCal),
      }));

    // Average daily macros over the window
    const dailyTotals = new Map<string, { cal: number; protein: number; fat: number }>();
    for (const m of meals) {
      const cur = dailyTotals.get(m.date) ?? { cal: 0, protein: 0, fat: 0 };
      cur.cal += m.nutrients.calories;
      cur.protein += m.nutrients.protein;
      cur.fat += m.nutrients.fat;
      dailyTotals.set(m.date, cur);
    }
    const dayCount = dailyTotals.size;
    const avgCal = Math.round(
      Array.from(dailyTotals.values()).reduce((s, d) => s + d.cal, 0) / dayCount
    );
    const avgProtein = Math.round(
      Array.from(dailyTotals.values()).reduce((s, d) => s + d.protein, 0) / dayCount
    );

    return NextResponse.json({
      window_days: days,
      sample_size: meals.length,
      days_with_logs: dayCount,
      avg_daily_calories: avgCal,
      avg_daily_protein_g: avgProtein,
      top_foods: topFoods,
    });
  } catch (error) {
    console.error("food-patterns error:", error);
    return NextResponse.json({ error: "Failed to fetch food patterns" }, { status: 500 });
  }
}
