import { NextRequest, NextResponse } from "next/server";
import { getHealthProfile } from "@/lib/notion";
import { Client } from "@notionhq/client";
import { cacheInvalidate } from "@/lib/cache";
import { healthProfilePatchSchema } from "@/lib/schemas/health-profile";

const notion = new Client({ auth: process.env.NOTION_TOKEN });

export async function GET() {
  try {
    const profile = await getHealthProfile();
    if (!profile) {
      return NextResponse.json(
        { error: "Health profile not set up" },
        { status: 404 }
      );
    }
    return NextResponse.json(profile);
  } catch (error) {
    console.error("Health profile error:", error);
    return NextResponse.json({ error: "Failed to fetch profile" }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const json = await request.json().catch(() => null);
    const parsed = healthProfilePatchSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }
    const body = parsed.data as Record<string, number | undefined>;
    const profile = await getHealthProfile();

    if (!profile) {
      return NextResponse.json({ error: "Health profile not found" }, { status: 404 });
    }

    // Map JS field names to the EXACT Notion property names used in lib/notion.ts
    const fieldMap: Record<string, string> = {
      weight: "Weight (kg)",
      height: "Height (cm)",
      age: "Age",
      bodyFatPercent: "Body Fat %",
      muscleMass: "Muscle Mass (kg)",
      bmr: "BMR",
      tdee: "TDEE",
      calorieTarget: "Calorie Target",
      proteinTarget: "Protein Target (g)",
      satFatLimit: "Sat Fat Limit (g)",
      stepGoal: "Step Goal",
      targetWeight: "Target Weight (kg)",
      targetBodyFatPercent: "Target Body Fat %",
    };

    const properties: Record<string, { number: number }> = {};
    for (const [jsKey, notionKey] of Object.entries(fieldMap)) {
      if (body[jsKey] !== undefined) {
        properties[notionKey] = { number: body[jsKey] };
      }
    }

    await notion.pages.update({
      page_id: profile.id,
      properties,
    });

    cacheInvalidate("health-profile");

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Update health profile error:", error);
    return NextResponse.json({ error: "Failed to update profile" }, { status: 500 });
  }
}
