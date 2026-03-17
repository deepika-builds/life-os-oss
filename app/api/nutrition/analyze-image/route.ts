import { NextRequest, NextResponse } from "next/server";
import { analyzeFoodImage } from "@/lib/claude";
import { getFoodLibrary } from "@/lib/notion";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { image, mimeType } = body as { image: string; mimeType: string };

    if (!image || !mimeType) {
      return NextResponse.json(
        { error: "Image and mimeType are required" },
        { status: 400 }
      );
    }

    const savedFoods = await getFoodLibrary();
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
