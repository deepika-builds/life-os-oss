import { NextRequest, NextResponse } from "next/server";
import { calculateCycleStatus, getPhaseGuidance } from "@/lib/cycle";
import { getRequestStorage } from "@/lib/storage/request";
import { localDateString } from "@/lib/date";
import { cyclePostSchema } from "@/lib/schemas/cycle";

export async function GET() {
  try {
    const storage = await getRequestStorage();
    const entries = await storage.getCycleEntries(10);
    const status = calculateCycleStatus(entries);

    if (!status) {
      return NextResponse.json({ status: null, tips: null, entries: [] });
    }

    const guidance = getPhaseGuidance(status.currentPhase, status.phaseDay, status.phaseTotalDays);

    // Parse mood and symptoms from most recent cycle entry
    const currentEntry = entries[0];
    const moodEntry = currentEntry?.symptoms?.find((s: string) => s.startsWith("Mood: "));
    const todayMood = moodEntry ? moodEntry.replace("Mood: ", "") : "";
    const todaySymptoms = currentEntry?.symptoms?.filter((s: string) => !s.startsWith("Mood: ")) ?? [];

    return NextResponse.json({ status, guidance, todayMood, todaySymptoms, entries: entries.slice(0, 3) });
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
      const entries = await storage.getCycleEntries(2);
      const today = localDateString();

      // Calculate cycle length for previous cycle
      let cycleNumber = 1;
      if (entries.length > 0) {
        const prev = entries[0];
        cycleNumber = prev.cycleNumber + 1;

        // Update previous cycle with its cycle length
        if (prev.periodStart) {
          const prevStart = new Date(prev.periodStart);
          const todayDate = new Date(today);
          const cycleLength = Math.floor(
            (todayDate.getTime() - prevStart.getTime()) / (1000 * 60 * 60 * 24)
          );
          await storage.updateCycleEntry(prev.id, { cycleLength });
        }
      }

      const id = await storage.createCycleEntry({
        cycleNumber,
        periodStart: today,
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
      const startDate = new Date(current.periodStart);
      const endDate = new Date(today);
      const periodLength = Math.floor(
        (endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24)
      ) + 1;

      await storage.updateCycleEntry(current.id, {
        periodEnd: today,
        periodLength,
        currentPhase: "Follicular",
      });

      return NextResponse.json({ periodEnd: today, periodLength });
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
      await storage.updateCycleEntry(current.id, { symptoms: symptomList });
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  } catch (error) {
    console.error("Cycle POST error:", error);
    return NextResponse.json({ error: "Failed to update cycle" }, { status: 500 });
  }
}
