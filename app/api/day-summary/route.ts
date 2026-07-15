import { NextRequest, NextResponse } from "next/server";
import { getRequestStorage } from "@/lib/storage/request";
import { calculateCycleStatus } from "@/lib/cycle";
import { buildDaySummary } from "@/lib/day-summary";
import { localDateString } from "@/lib/date";
import { safeMessage } from "@/lib/error-response";

// One-shot payload for the rebuilt Today screen: the four domain cards + the
// day-close result + the voice line + meal groups + the cycle phase word,
// assembled server-side so Today fetches ONE endpoint instead of fanning out.
// All domain reads go through the storage adapter (Notion self-host / Supabase
// hosted). Auth-gated by middleware like the other /api/* nutrition routes.

export async function GET(request: NextRequest) {
  try {
    const date = request.nextUrl.searchParams.get("date") ?? localDateString();
    const storage = await getRequestStorage();

    const [meals, fitness, wellness, skincare, cycleEntries, profile] = await Promise.all([
      storage.getTodayNutrition(date),
      storage.getTodayFitness(date),
      storage.getWellnessEntry(date),
      storage.getSkincareEntry(date),
      storage.getCycleEntries(10),
      storage.getHealthProfile(),
    ]);

    const cycleStatus = calculateCycleStatus(cycleEntries);

    // The clock is read here (in the route) and passed to the pure assembler.
    // Prefer the client's local hour (`?hour=`) so the greeting/nudges follow
    // the USER's timezone, not the server's; fall back to the server hour.
    const hourParam = request.nextUrl.searchParams.get("hour");
    const parsedHour = hourParam !== null ? Number(hourParam) : NaN;
    const hour =
      Number.isInteger(parsedHour) && parsedHour >= 0 && parsedHour <= 23
        ? parsedHour
        : new Date().getHours();

    const summary = buildDaySummary({
      date,
      hour,
      meals,
      profile,
      fitness,
      wellness,
      skincare,
      cycleStatus,
    });

    return NextResponse.json(summary);
  } catch (error) {
    console.error("Day summary error:", error);
    return NextResponse.json(
      { error: safeMessage(error, "Failed to build day summary") },
      { status: 500 }
    );
  }
}
