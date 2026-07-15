import { NextRequest, NextResponse } from "next/server";
import { getRequestStorage } from "@/lib/storage/request";
import { isValidDateString } from "@/lib/date";
import { safeMessage } from "@/lib/error-response";
import type { DailyNutritionLog } from "@/lib/types";

// Pure day-math on a YYYY-MM-DD string. `new Date(date)` parses a bare
// YYYY-MM-DD as UTC midnight, and the UTC accessor/setter keep the shift
// DST-safe — same trick app/api/weight/route.ts uses for its range clamp.
function offsetDate(date: string, days: number): string {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// GET /api/nutrition/recent-day?before=<date> — LOG AGAIN's 7-day fallback.
// Returns the NEAREST day strictly before `before` that has logged meals,
// searching at most 7 days back via one range read; `{ date: null, meals: [] }`
// when the whole week is empty. `meals` passes through as the today-route's
// shape does (same DailyNutritionLog[] the log-sheet's groupYesterday already
// consumes) — no totals/targets computed here, this is a slim lookup only.
export async function GET(request: NextRequest) {
  try {
    const before = request.nextUrl.searchParams.get("before");
    if (!before) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }
    // Round-trip proof (see isValidDateString): rejects unparseable strings
    // AND rollover dates ("2026-02-30" → Mar 2), same guard app/api/cycle
    // uses for its date fields.
    if (!isValidDateString(before)) {
      return NextResponse.json({ error: "Invalid date" }, { status: 400 });
    }

    const start = offsetDate(before, -7);
    const end = offsetDate(before, -1);
    const storage = await getRequestStorage();
    const meals: DailyNutritionLog[] = await storage.getNutritionRange(start, end);

    // Nearest-wins: the max date among all dates with at least one meal,
    // regardless of the adapter's own result ordering.
    let foundDate: string | null = null;
    for (const m of meals) {
      if (foundDate === null || m.date > foundDate) foundDate = m.date;
    }

    const dayMeals = foundDate ? meals.filter((m) => m.date === foundDate) : [];
    return NextResponse.json({ date: foundDate, meals: dayMeals });
  } catch (error) {
    console.error("Recent-day nutrition error:", error);
    return NextResponse.json(
      { error: safeMessage(error, "Failed to fetch recent day") },
      { status: 500 }
    );
  }
}
