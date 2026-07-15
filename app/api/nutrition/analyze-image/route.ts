import { NextRequest, NextResponse } from "next/server";
import { analyzeFoodImage, analyzeNutritionLabel } from "@/lib/claude";
import { getRequestStorage } from "@/lib/storage/request";
import { analyzeImageSchema, imageMimeTypeSchema } from "@/lib/schemas/nutrition";

export async function POST(request: NextRequest) {
  try {
    const json = await request.json().catch(() => null);
    const parsed = analyzeImageSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }
    const { image, mimeType, kind } = parsed.data;

    if (!image || !mimeType) {
      return NextResponse.json(
        { error: "Image and mimeType are required" },
        { status: 400 }
      );
    }

    // P2-2: only accept real image mime types; reject anything else.
    if (!imageMimeTypeSchema.safeParse(mimeType).success) {
      return NextResponse.json(
        { error: "Unsupported image type. Allowed: jpeg, png, gif, webp." },
        { status: 400 }
      );
    }

    // Packaged-food label photo: read the nutrition facts panel instead of
    // estimating a plate. No food-library fetch — a label carries its own
    // numbers, so library matching doesn't apply. Results are still LLM
    // estimates, so tag them "estimate" the same way the text-estimate flow
    // does (log-sheet.tsx runEstimate) — the review UI's amber "check me"
    // badge keys off this source value.
    if (kind === "label") {
      const labelItems = await analyzeNutritionLabel(image, mimeType);
      const items = labelItems.map((item) => ({ ...item, source: "estimate" as const }));
      return NextResponse.json({
        items,
        rawInput: "[label]",
        inputMethod: "Image",
      });
    }

    const storage = await getRequestStorage();
    const savedFoods = await storage.getFoodLibrary();
    const items = await analyzeFoodImage(image, mimeType, savedFoods);

    return NextResponse.json({
      items,
      rawInput: "[image]",
      inputMethod: "Image",
    });
  } catch (error) {
    console.error("Image analysis error:", error);
    return NextResponse.json(
      { error: "Failed to analyze food image" },
      { status: 500 }
    );
  }
}
