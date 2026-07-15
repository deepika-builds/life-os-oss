import { NextRequest, NextResponse } from "next/server";
import { getRequestStorage } from "@/lib/storage/request";
import { localDateString } from "@/lib/date";
import { weightPostSchema, weightGetSchema } from "@/lib/schemas/weight";
import { safeMessage } from "@/lib/error-response";

// storage.upsertWeightEntry throws a message containing "not configured"
// (lib/weight.ts's notConfiguredError()) when the self-host backend has no
// NOTION_WEIGHT_LOG_DB set up — see app/api/push/subscribe/route.ts for the
// same convention. Unlike push (which 503s), weight's UX degrades honestly
// instead: the write still reports 200 with `configured: false` so the
// profile-only path keeps working with no history DB (.env.example's
// "honest-degrade, no 503" promise).
function isNotConfiguredError(error: unknown): boolean {
  return error instanceof Error && error.message.includes("not configured");
}

// GET /api/weight?start&end — entries in-window (oldest first) + whether the
// backend has a weight store set up at all + the goal line from the profile.
export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const parsed = weightGetSchema.safeParse({
      start: searchParams.get("start"),
      end: searchParams.get("end"),
    });
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    // Range guard: an inverted span is a caller bug; an oversized one would
    // walk unbounded Notion pagination on every cache miss (same server-side
    // clamping stance as app/api/voice/food-patterns/route.ts). Clamp the
    // START upward to end - 365 days and keep `end` — recent data is what
    // the trend card needs. Both bounds are schema-validated YYYY-MM-DD, so
    // `new Date(...)` parses them as UTC midnight and the day math is
    // DST-safe via the UTC accessors.
    const { end } = parsed.data;
    let { start } = parsed.data;
    if (end < start) {
      return NextResponse.json({ error: "Invalid range" }, { status: 400 });
    }
    const MAX_SPAN_DAYS = 365;
    const spanDays =
      (new Date(end).getTime() - new Date(start).getTime()) / 86_400_000;
    if (spanDays > MAX_SPAN_DAYS) {
      const clamped = new Date(end);
      clamped.setUTCDate(clamped.getUTCDate() - MAX_SPAN_DAYS);
      start = clamped.toISOString().slice(0, 10);
    }

    const storage = await getRequestStorage();
    const [entries, configured, profile] = await Promise.all([
      storage.getWeightEntries(start, end),
      storage.isWeightLogConfigured(),
      storage.getHealthProfile(),
    ]);

    return NextResponse.json({
      entries,
      configured,
      targetWeightKg: profile?.targetWeight ?? 0,
    });
  } catch (error) {
    console.error("Weight GET error:", error);
    return NextResponse.json(
      { error: safeMessage(error, "Failed to fetch weight") },
      { status: 500 }
    );
  }
}

// POST /api/weight { weightKg, date? } — upsert-on-date (same-day re-log
// overwrites). Only a TODAY-dated entry also patches profile.weight — a
// backdated correction never clobbers the current reading. The profile sync
// runs even when the weight-store write reported unconfigured, so self-host
// without the optional DB doesn't regress the existing profile-only flow.
export async function POST(request: NextRequest) {
  try {
    const json = await request.json().catch(() => null);
    const parsed = weightPostSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }

    const today = localDateString();
    const date = parsed.data.date ?? today;

    // NaN guard FIRST, then the lexicographic future check — same order as
    // app/api/cycle/route.ts, so "2026-13-40" trips the NaN guard (and its
    // exact "Invalid date" message) rather than the future-date compare.
    if (Number.isNaN(new Date(date).getTime())) {
      return NextResponse.json({ error: "Invalid date" }, { status: 400 });
    }
    if (date > today) {
      return NextResponse.json(
        { error: "Date can't be in the future" },
        { status: 400 }
      );
    }

    const storage = await getRequestStorage();

    let configured = true;
    try {
      await storage.upsertWeightEntry(date, parsed.data.weightKg);
    } catch (error) {
      if (!isNotConfiguredError(error)) {
        console.error("Weight POST error:", error);
        return NextResponse.json(
          { error: safeMessage(error, "Failed to save weight") },
          { status: 500 }
        );
      }
      configured = false;
    }

    if (date === today) {
      const profile = await storage.getHealthProfile();
      if (profile) {
        await storage.updateHealthProfile(profile.id, { weight: parsed.data.weightKg });
      }
    }

    return NextResponse.json({ configured });
  } catch (error) {
    console.error("Weight POST error:", error);
    return NextResponse.json(
      { error: safeMessage(error, "Failed to save weight") },
      { status: 500 }
    );
  }
}
