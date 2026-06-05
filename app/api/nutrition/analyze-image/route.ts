import { NextRequest, NextResponse } from "next/server";
import { analyzeFoodImage } from "@/lib/claude";
import { getRequestStorage } from "@/lib/storage/request";
import { analyzeImageSchema, imageMimeTypeSchema } from "@/lib/schemas/nutrition";

export async function POST(request: NextRequest) {
  try {
    const json = await request.json().catch(() => null);
    const parsed = analyzeImageSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }
    const { image, mimeType } = parsed.data;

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
