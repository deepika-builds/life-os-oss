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
    const body = await request.json();
    const date = body.date ?? localDateString();

    const existing = await getSkincareEntry(date);

    const amProducts: AMProduct[] = body.amProducts ?? [];
    const pmProducts: PMProduct[] = body.pmProducts ?? [];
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
