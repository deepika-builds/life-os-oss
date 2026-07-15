import { NextRequest, NextResponse } from "next/server";
import { calculateStreaks, getJournalPrompt } from "@/lib/wellness";
import { getRequestStorage } from "@/lib/storage/request";
import { localDateString } from "@/lib/date";
import { wellnessPostSchema, wellnessRangeSchema } from "@/lib/schemas/wellness";

// GET /api/wellness — single-date mode (default): today's entry + streaks +
// journal prompt. GET /api/wellness?start&end — range mode: a slim
// {date, score, tags}[] payload for /trends' mood chart AND /cycle's
// symptom-timing patterns (lib/symptom-patterns.ts). Range mode is
// privacy-scoped on purpose (no journal text leaves this route — mood TAGS
// do, structured MoodTag[] only) so it only triggers when BOTH start and
// end are present; either alone falls through to single-date mode
// untouched.
export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const rangeStart = searchParams.get("start");
    const rangeEnd = searchParams.get("end");

    if (rangeStart !== null && rangeEnd !== null) {
      const parsed = wellnessRangeSchema.safeParse({ start: rangeStart, end: rangeEnd });
      if (!parsed.success) {
        return NextResponse.json({ error: "Invalid request" }, { status: 400 });
      }

      const { end } = parsed.data;
      let { start } = parsed.data;
      if (end < start) {
        return NextResponse.json({ error: "Invalid range" }, { status: 400 });
      }
      // Range guard: an inverted span is a caller bug; an oversized one would
      // walk unbounded Notion pagination on every cache miss (same server-side
      // clamping stance as app/api/weight/route.ts GET). Clamp the START
      // upward to end - 365 days and keep `end` — recent data is what the
      // trend chart needs. Both bounds are schema-validated YYYY-MM-DD, so
      // `new Date(...)` parses them as UTC midnight and the day math is
      // DST-safe via the UTC accessors.
      const MAX_SPAN_DAYS = 365;
      const spanDays =
        (new Date(end).getTime() - new Date(start).getTime()) / 86_400_000;
      if (spanDays > MAX_SPAN_DAYS) {
        const clamped = new Date(end);
        clamped.setUTCDate(clamped.getUTCDate() - MAX_SPAN_DAYS);
        start = clamped.toISOString().slice(0, 10);
      }

      // One wellness entry per day max, so the 365-day clamp bounds real results;
      // +35 headroom for cushion. KNOWN GAP: the Notion adapter issues a single
      // non-paginated query (page_size caps at 100), so self-host Notion returns
      // at most ~100 newest entries on wide windows — fine for the 7/30-day trends
      // UI, tracked for the full-window case (see lib/wellness.ts JSDoc).
      const RANGE_FETCH_LIMIT = MAX_SPAN_DAYS + 35;

      const storage = await getRequestStorage();
      const recentEntries = await storage.getRecentWellnessEntries(RANGE_FETCH_LIMIT);

      // Qualification: a day counts if it has a mood SCORE, mood TAGS, or
      // both — a tag-only day (logged Mind entry with tags but no 1-5
      // score) is still real signal for symptom-pattern timing (see
      // lib/symptom-patterns.ts) even though it has no line-chart value.
      // Shape stays stable either way: `score` is `number | null`, `tags`
      // is always an array (possibly empty). Only score and tags leave this
      // route — journalEntry/journalPrompt/id/time never do (see the
      // privacy pin in __tests__/api/wellness-range.test.ts).
      const moods = recentEntries
        .filter(
          (e) =>
            e.date >= start &&
            e.date <= end &&
            (e.moodScore !== "" || e.moodTags.length > 0)
        )
        .map((e) => ({
          date: e.date,
          score: e.moodScore !== "" ? Number(e.moodScore) : null,
          tags: e.moodTags,
        }))
        .sort((a, b) => a.date.localeCompare(b.date));

      return NextResponse.json({ moods });
    }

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
