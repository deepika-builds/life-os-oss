import { NextRequest, NextResponse } from "next/server";
import { calculateCycleStatus, getPhaseGuidance, typicalPeriodLength } from "@/lib/cycle";
import { getRequestStorage } from "@/lib/storage/request";
import { localDateString, isValidDateString } from "@/lib/date";
import { cyclePostSchema } from "@/lib/schemas/cycle";

/**
 * Shifts a YYYY-MM-DD string by `days`, noon-anchored per the house DST idiom
 * (see mondayOf in lib/date.ts): anchoring at 12:00 keeps a ±1h DST jump from
 * crossing a day boundary before the date string is re-derived.
 */
function shiftDateString(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T12:00:00`);
  d.setDate(d.getDate() + days);
  return localDateString(d);
}

export async function GET() {
  try {
    const storage = await getRequestStorage();
    // 24 for the HISTORY fold-out (month grid + editable rows); `entries`
    // below stays capped at 3 — existing callers depend on that shape.
    const entries = await storage.getCycleEntries(24);
    const status = calculateCycleStatus(entries);

    if (!status) {
      return NextResponse.json({ status: null, tips: null, entries: [], history: [] });
    }

    const guidance = getPhaseGuidance(status.currentPhase, status.phaseDay, status.phaseTotalDays);

    // Parse mood and symptoms from most recent cycle entry
    const currentEntry = entries[0];
    const moodEntry = currentEntry?.symptoms?.find((s: string) => s.startsWith("Mood: "));
    const todayMood = moodEntry ? moodEntry.replace("Mood: ", "") : "";
    const todaySymptoms = currentEntry?.symptoms?.filter((s: string) => !s.startsWith("Mood: ")) ?? [];

    return NextResponse.json({
      status,
      guidance,
      todayMood,
      todaySymptoms,
      entries: entries.slice(0, 3),
      history: entries,
    });
  } catch (error) {
    console.error("Cycle GET error:", error);
    return NextResponse.json({ error: "Failed to fetch cycle data" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const json = await request.json().catch(() => null);
    const parsed = cyclePostSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }
    const body = parsed.data;
    const { action } = body;
    const storage = await getRequestStorage();

    if (action === "period_started") {
      // 12 (not 2): only entries[0] drives validation/updates, but the whole
      // window feeds typicalPeriodLength's median for the auto-close below.
      const entries = await storage.getCycleEntries(12);
      const today = localDateString();
      const startDate = body.date ?? today;

      // Round-trip proof (see isValidDateString): rejects unparseable strings
      // AND rollover dates ("2026-02-30" → Mar 2) that a NaN check misses.
      if (!isValidDateString(startDate)) {
        return NextResponse.json({ error: "Invalid date" }, { status: 400 });
      }

      if (startDate > today) {
        return NextResponse.json(
          { error: "Start date can't be in the future" },
          { status: 400 }
        );
      }

      let cycleNumber = 1;
      if (entries.length > 0) {
        const prev = entries[0];
        cycleNumber = prev.cycleNumber + 1;

        // A new period can't start during (or before) the previous bleed
        // window — compare against the previous period's end when known.
        const prevBoundary = prev.periodEnd ?? prev.periodStart;
        if (prevBoundary && startDate <= prevBoundary) {
          return NextResponse.json(
            { error: "That date overlaps your previous cycle" },
            { status: 400 }
          );
        }

        // Update previous cycle with its cycle length
        if (prev.periodStart) {
          const prevStart = new Date(prev.periodStart);
          const startD = new Date(startDate);
          const cycleLength = Math.floor(
            (startD.getTime() - prevStart.getTime()) / (1000 * 60 * 60 * 24)
          );
          const prevUpdates: {
            cycleLength: number;
            periodEnd?: string;
            periodLength?: number;
            notes?: string;
          } = { cycleLength };

          // Auto-close a still-open previous period so it can't bleed
          // forever: estimate its end from the user's own history, capped at
          // the day before the new start. The overlap guard above guarantees
          // startDate > prevStart, so the cap is always >= prevStart — a
          // valid >=1-day bleed. Merged into the SINGLE update for prev (two
          // sequential writes would tear on failure). The end is an ESTIMATE
          // and the appended note says so; HISTORY is the escape hatch.
          if (prev.periodEnd == null) {
            const typicalEnd = shiftDateString(prev.periodStart, typicalPeriodLength(entries) - 1);
            const capEnd = shiftDateString(startDate, -1);
            const periodEnd = typicalEnd < capEnd ? typicalEnd : capEnd;
            // Same inclusive +1 formula as period_ended below.
            const periodLength = Math.floor(
              (new Date(periodEnd).getTime() - prevStart.getTime()) / (1000 * 60 * 60 * 24)
            ) + 1;
            const note = "Period end estimated (auto-closed when the next period was logged).";
            prevUpdates.periodEnd = periodEnd;
            prevUpdates.periodLength = periodLength;
            prevUpdates.notes = prev.notes ? `${prev.notes}\n${note}` : note;
          }

          await storage.updateCycleEntry(prev.id, prevUpdates);
        }
      }

      const id = await storage.createCycleEntry({
        cycleNumber,
        periodStart: startDate,
        periodEnd: null,
        periodLength: 0,
        cycleLength: 0,
        currentPhase: "Menstrual",
        symptoms: [],
        notes: "",
      });

      return NextResponse.json({ id, cycleNumber });
    }

    if (action === "period_ended") {
      const entries = await storage.getCycleEntries(1);
      if (entries.length === 0) {
        return NextResponse.json({ error: "No active cycle found" }, { status: 400 });
      }

      const current = entries[0];
      const today = localDateString();
      const endDateStr = body.date ?? today;

      // Round-trip proof, same as period_started above.
      if (!isValidDateString(endDateStr)) {
        return NextResponse.json({ error: "Invalid date" }, { status: 400 });
      }

      if (endDateStr > today) {
        return NextResponse.json(
          { error: "End date can't be in the future" },
          { status: 400 }
        );
      }
      if (endDateStr < current.periodStart) {
        return NextResponse.json(
          { error: "End date can't be before the period started" },
          { status: 400 }
        );
      }

      const startDate = new Date(current.periodStart);
      const endDate = new Date(endDateStr);
      const periodLength = Math.floor(
        (endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24)
      ) + 1;

      // Sanity cap: a stale "period ended" tap months later must not write a
      // multi-week bleed (the real 46-day corruption). 14 exactly passes;
      // genuinely unusual data goes through HISTORY, which stays uncapped.
      if (periodLength > 14) {
        return NextResponse.json(
          {
            error: `That would be a ${periodLength}-day period — if the dates are right, edit it from HISTORY`,
          },
          { status: 400 }
        );
      }

      await storage.updateCycleEntry(current.id, {
        periodEnd: endDateStr,
        periodLength,
        currentPhase: "Follicular",
      });

      return NextResponse.json({ periodEnd: endDateStr, periodLength });
    }

    if (action === "log_daily") {
      const entries = await storage.getCycleEntries(1);
      if (entries.length === 0) {
        return NextResponse.json({ error: "No active cycle found" }, { status: 400 });
      }
      const current = entries[0];
      const { mood, symptoms }: { mood?: string; symptoms?: string[] } = body;
      const symptomList: string[] = symptoms ?? [];
      if (mood) symptomList.unshift(`Mood: ${mood}`);

      // Merge today's non-Mood symptoms into the date-stamped log — append
      // today iff absent, per symptom. Existing symptoms/dates not in
      // today's list are carried forward untouched (deep-copied so the
      // source entry's arrays aren't mutated). Rides the SAME
      // updateCycleEntry call as the symptoms write below (one write, not
      // two — see lib/cycle.ts's unknown-column degrade for why this can't
      // silently split into a fatal second write).
      const today = localDateString();
      const symptomLog: Record<string, string[]> = {};
      for (const [key, dates] of Object.entries(current.symptomLog ?? {})) {
        symptomLog[key] = [...dates];
      }
      for (const s of symptomList) {
        if (s.startsWith("Mood: ")) continue;
        const dates = symptomLog[s] ?? [];
        if (!dates.includes(today)) dates.push(today);
        symptomLog[s] = dates;
      }

      // Omit symptomLog entirely when the merged map is empty (a mood-only
      // or symptomless log on an entry with no dated history yet): writing
      // `{}` would needlessly diverge from the absent state it means, and a
      // legacy Notion DB without the "Symptom Log" column would pay the
      // throw-retry double round-trip (lib/cycle.ts degrade path) on every
      // such log for nothing.
      await storage.updateCycleEntry(current.id, {
        symptoms: symptomList,
        ...(Object.keys(symptomLog).length > 0 ? { symptomLog } : {}),
      });
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  } catch (error) {
    console.error("Cycle POST error:", error);
    return NextResponse.json({ error: "Failed to update cycle" }, { status: 500 });
  }
}
