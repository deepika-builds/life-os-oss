import { NextRequest, NextResponse } from "next/server";
import {
  getWellnessEntry,
  getRecentWellnessEntries,
  createWellnessEntry,
  updateWellnessEntry,
  calculateStreaks,
  getJournalPrompt,
} from "@/lib/wellness";
import { localDateString } from "@/lib/date";

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const date = searchParams.get("date") ?? localDateString();

    const [entry, recentEntries] = await Promise.all([
      getWellnessEntry(date),
      getRecentWellnessEntries(30),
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
    const body = await request.json();
    const date = body.date ?? localDateString();

    // Check if entry exists for today
    const existing = await getWellnessEntry(date);

    if (existing) {
      // Update existing entry
      await updateWellnessEntry(existing.id, {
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

    const id = await createWellnessEntry({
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
