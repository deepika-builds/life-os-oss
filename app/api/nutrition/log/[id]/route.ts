import { NextRequest, NextResponse } from "next/server";
import { getRequestStorage } from "@/lib/storage/request";
import { cacheInvalidateMatch } from "@/lib/cache";
import type { NutrientValues } from "@/lib/types";
import { updateMealSchema } from "@/lib/schemas/nutrition";

// P2-4: a logged-meal write only invalidates nutrition reads. The route only
// receives the meal id (no date), so we can't pin a single `nutrition:<date>`
// key — but we can scope the eviction to the nutrition cache namespace instead
// of relying on a prefix call that missed `nutrition-range:` keys. This drops
// both `nutrition:<date>` snapshots and `nutrition-range:<start>:<end>` windows
// while leaving unrelated caches (food-library, health-profile, …) intact.
async function invalidateNutritionCaches(): Promise<void> {
  await cacheInvalidateMatch(
    (key) => key.startsWith("nutrition:") || key.startsWith("nutrition-range:")
  );
}

// DELETE — archive the logged meal (soft delete)
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const storage = await getRequestStorage();
    await storage.deleteDailyLog(id);
    await invalidateNutritionCaches();
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Delete meal error:", error);
    return NextResponse.json({ error: "Failed to delete meal" }, { status: 500 });
  }
}

// PATCH — update nutrient values (used when changing multiplier)
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const json = await request.json().catch(() => null);
    const parsed = updateMealSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }
    const body = parsed.data as unknown as { nutrients: NutrientValues };
    if (!body.nutrients) {
      return NextResponse.json({ error: "nutrients required" }, { status: 400 });
    }

    const storage = await getRequestStorage();
    await storage.updateDailyLogNutrients(id, body.nutrients);

    await invalidateNutritionCaches();
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Update meal error:", error);
    return NextResponse.json({ error: "Failed to update meal" }, { status: 500 });
  }
}
