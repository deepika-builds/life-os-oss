import { NextRequest, NextResponse } from "next/server";
import {
  getSkincareEntry,
  getRecentSkincareEntries,
  createSkincareEntry,
  updateSkincareEntry,
  calculateStreaks,
  buildCalendarData,
} from "@/lib/skincare";
import type { AMProduct, PMProduct } from "@/lib/skincare";
import { localDateString } from "@/lib/date";
import { skincarePostSchema } from "@/lib/schemas/skincare";

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const date = searchParams.get("date") ?? localDateString();

    const [entry, recentEntries] = await Promise.all([
      getSkincareEntry(date),
      getRecentSkincareEntries(31),
    ]);

    const streaks = calculateStreaks(recentEntries);
    const calendar = buildCalendarData(recentEntries);

    return NextResponse.json({
      entry,
      streaks,
      calendar,
    });
  } catch (error) {
    console.error("Skincare GET error:", error);
    return NextResponse.json({ error: "Failed to fetch skincare data" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const json = await request.json().catch(() => null);
    const parsed = skincarePostSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }
    const body = parsed.data;
    const date = body.date ?? localDateString();

    const existing = await getSkincareEntry(date);

    const amProducts: AMProduct[] = (body.amProducts ?? []) as AMProduct[];
    const pmProducts: PMProduct[] = (body.pmProducts ?? []) as PMProduct[];
    const amDone = body.amDone ?? amProducts.length === 5;
    const pmDone = body.pmDone ?? pmProducts.length === 5;

    if (existing) {
      await updateSkincareEntry(existing.id, {
        amDone,
        amProducts,
        pmDone,
        pmProducts,
        skinNotes: body.skinNotes ?? "",
      });
      return NextResponse.json({ id: existing.id, updated: true });
    }

    const id = await createSkincareEntry({
      date,
      amDone,
      amProducts,
      pmDone,
      pmProducts,
      skinNotes: body.skinNotes ?? "",
    });

    return NextResponse.json({ id, updated: false });
  } catch (error) {
    console.error("Skincare POST error:", error);
    return NextResponse.json({ error: "Failed to save skincare entry" }, { status: 500 });
  }
}
