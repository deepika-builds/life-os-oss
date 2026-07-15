import { NextRequest, NextResponse } from "next/server";
import { getRequestStorage } from "@/lib/storage/request";
import { createSavedMealSchema } from "@/lib/schemas/saved-meals";
import { safeMessage } from "@/lib/error-response";
import type { AnalyzedFood } from "@/lib/types";

// storage.createSavedMeal (and deleteSavedMeal, in [id]/route.ts) throw a
// message containing "not configured" (lib/saved-meals.ts's
// notConfiguredError()) when the self-host backend has no
// NOTION_SAVED_MEALS_DB set up — same convention as app/api/weight/route.ts.
// Combos degrade honestly instead of 503ing: the write still reports 200
// with `configured: false` so the rest of the UI (Today logging, etc.) keeps
// working with no combos DB.
function isNotConfiguredError(error: unknown): boolean {
  return error instanceof Error && error.message.includes("not configured");
}

// GET /api/saved-meals — all saved combos, newest first, + whether the
// backend has a saved-meals store set up at all.
export async function GET() {
  try {
    const storage = await getRequestStorage();
    const [combos, configured] = await Promise.all([
      storage.getSavedMeals(),
      storage.isSavedMealsConfigured(),
    ]);

    return NextResponse.json({ combos, configured });
  } catch (error) {
    console.error("Saved meals GET error:", error);
    return NextResponse.json(
      { error: safeMessage(error, "Failed to fetch saved meals") },
      { status: 500 }
    );
  }
}

// POST /api/saved-meals { name, items } — create a new saved combo.
export async function POST(request: NextRequest) {
  try {
    const json = await request.json().catch(() => null);
    const parsed = createSavedMealSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }

    const storage = await getRequestStorage();

    // Schema validation only requires `name` + `nutrients.calories` per item
    // (see lib/schemas/saved-meals.ts) — everything else passes through
    // untyped, so the cast mirrors app/api/nutrition/log/[id]/route.ts's
    // `body.nutrients as unknown as NutrientValues`.
    const items = parsed.data.items as unknown as AnalyzedFood[];

    let configured = true;
    try {
      await storage.createSavedMeal(parsed.data.name, items);
    } catch (error) {
      if (!isNotConfiguredError(error)) {
        console.error("Saved meals POST error:", error);
        return NextResponse.json(
          { error: safeMessage(error, "Failed to save combo") },
          { status: 500 }
        );
      }
      configured = false;
    }

    return NextResponse.json({ configured });
  } catch (error) {
    console.error("Saved meals POST error:", error);
    return NextResponse.json(
      { error: safeMessage(error, "Failed to save combo") },
      { status: 500 }
    );
  }
}
