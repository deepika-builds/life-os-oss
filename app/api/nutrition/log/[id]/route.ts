import { NextRequest, NextResponse } from "next/server";
import { Client } from "@notionhq/client";
import { cacheInvalidate } from "@/lib/cache";
import type { NutrientValues } from "@/lib/types";
import { NUTRIENT_KEYS } from "@/lib/constants";
import { updateMealSchema } from "@/lib/schemas/nutrition";

const notion = new Client({ auth: process.env.NOTION_TOKEN });

const NUTRIENT_PROP_NAMES: Record<string, string> = {
  calories: "Calories", protein: "Protein", carbs: "Carbs", fat: "Fat",
  fiber: "Fiber", sugar: "Sugar", saturatedFat: "Saturated Fat",
  iron: "Iron", zinc: "Zinc", magnesium: "Magnesium", calcium: "Calcium",
  b12: "B12", vitaminD: "Vitamin D", folate: "Folate",
  potassium: "Potassium", sodium: "Sodium",
};

// DELETE — archive the Notion page (soft delete)
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    await notion.pages.update({ page_id: id, archived: true });
    cacheInvalidate("nutrition:");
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

    const properties: Record<string, unknown> = {};
    for (const key of NUTRIENT_KEYS) {
      const propName = NUTRIENT_PROP_NAMES[key];
      properties[propName] = {
        number: (body.nutrients as unknown as Record<string, number>)[key] ?? 0,
      };
    }

    await notion.pages.update({
      page_id: id,
      properties: properties as Record<string, never>,
    });

    cacheInvalidate("nutrition:");
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Update meal error:", error);
    return NextResponse.json({ error: "Failed to update meal" }, { status: 500 });
  }
}
