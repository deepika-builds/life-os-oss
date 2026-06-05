import { NextRequest, NextResponse } from "next/server";
import { calculateStreaks, getJournalPrompt } from "@/lib/wellness";
import { getRequestStorage } from "@/lib/storage/request";
import { localDateString } from "@/lib/date";
import { wellnessPostSchema } from "@/lib/schemas/wellness";

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const date = searchParams.get("date") ?? localDateString();

    const storage = await getRequestStorage();
    const [entry, recentEntries] = await Promise.all([
      storage.getWellnessEntry(date),
      storage.getRecentWellnessEntries(30),
    ]);

    const streaks = calculateStreaks(recentEntries);
    const prompt = getJournalPrompt();

    return NextResponse.json({
      entry,
      streaks,
      prompt,
    });
  } catch (error) {
    console.error("Wellness GET error:", error);
    return NextResponse.json({ error: "Failed to fetch wellness data" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const json = await request.json().catch(() => null);
    const parsed = wellnessPostSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }
    // Notion enums (MoodScore/MoodTag/etc.) are free-form multi-select strings
    // here; the lib accepts whatever value the user configured, so keep the
    // downstream type loose as it was pre-validation.
    const body = parsed.data as Record<string, any>;
    const date = body.date ?? localDateString();

    const storage = await getRequestStorage();
    // Check if entry exists for today
    const existing = await storage.getWellnessEntry(date);

    if (existing) {
      // Update existing entry
      await storage.updateWellnessEntry(existing.id, {
        moodScore: body.moodScore,
        moodTags: body.moodTags ?? [],
        journalEntry: body.journalEntry ?? "",
        journalPrompt: body.journalPrompt ?? "",
        meditationDone: body.meditationDone ?? false,
        meditationDuration: body.meditationDuration ?? 0,
        meditationType: body.meditationType ?? "",
        cyclePhase: body.cyclePhase ?? "",
      });
      return NextResponse.json({ id: existing.id, updated: true });
    }

    // Create new entry
    const hour = new Date().getHours();
    const timeOfDay = hour < 12 ? "Morning" : hour < 17 ? "Afternoon" : "Evening";

    const id = await storage.createWellnessEntry({
      date,
      time: timeOfDay,
      moodScore: body.moodScore ?? "",
      moodTags: body.moodTags ?? [],
      journalEntry: body.journalEntry ?? "",
      journalPrompt: body.journalPrompt ?? "",
      meditationDone: body.meditationDone ?? false,
      meditationDuration: body.meditationDuration ?? 0,
      meditationType: body.meditationType ?? "",
      cyclePhase: body.cyclePhase ?? "",
    });

    return NextResponse.json({ id, updated: false });
  } catch (error) {
    console.error("Wellness POST error:", error);
    return NextResponse.json({ error: "Failed to save wellness entry" }, { status: 500 });
  }
}
