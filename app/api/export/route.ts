// ── Data export ────────────────────────────────────────────────────────────
//
// GET assembles the signed-in user's data into a single JSON download — the OSS
// "your data is yours" promise. Auth-gated by default (not in middleware's
// PUBLIC_API_PREFIXES); in hosted mode RLS scopes every adapter query to the
// requesting user, in self-host it reads that install's Notion data.
//
// We gather what the StorageAdapter can return cheaply — one query per domain,
// no per-date loops:
//   • profile        — getHealthProfile()
//   • nutrition      — getNutritionRange(last 365 days → today)
//   • foodLibrary    — getFoodLibrary()
//   • cycles         — getCycleEntries(50)
//   • wellness       — getRecentWellnessEntries(50)
//   • skincare       — getRecentSkincareEntries(50)
//   • fitness        — getWeekFitness(last 7 days): the adapter only exposes
//                      per-date / per-week fitness reads (no arbitrary range),
//                      so the export is limited to the last week (see `notes`).

import { NextResponse } from "next/server";
import { getRequestStorage } from "@/lib/storage/request";
import { activeBackend } from "@/lib/storage";
import { localDateString, localDateStringOffset } from "@/lib/date";
import { safeMessage } from "@/lib/error-response";

export async function GET() {
  try {
    const storage = await getRequestStorage();

    const today = localDateString();
    const nutritionStart = localDateStringOffset(-365);
    const fitnessStart = localDateStringOffset(-6); // getWeekFitness → [start, start+6] = last 7 days

    const [profile, nutrition, foodLibrary, cycles, wellness, skincare, fitness] =
      await Promise.all([
        storage.getHealthProfile(),
        storage.getNutritionRange(nutritionStart, today),
        storage.getFoodLibrary(),
        storage.getCycleEntries(50),
        storage.getRecentWellnessEntries(50),
        storage.getRecentSkincareEntries(50),
        storage.getWeekFitness(fitnessStart),
      ]);

    const payload = {
      exportedAt: new Date().toISOString(),
      backend: activeBackend(),
      profile,
      nutrition,
      foodLibrary,
      cycles,
      wellness,
      skincare,
      fitness,
      notes: {
        fitness:
          "fitness limited to the last 7 days — the storage adapter exposes only per-date / per-week fitness reads, not an arbitrary range",
      },
    };

    return new NextResponse(JSON.stringify(payload, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Content-Disposition": `attachment; filename="lifeos-export-${today}.json"`,
      },
    });
  } catch (error) {
    console.error("Export error:", error);
    return NextResponse.json(
      { error: safeMessage(error, "Failed to export data") },
      { status: 500 }
    );
  }
}
