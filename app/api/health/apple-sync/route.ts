import { NextRequest, NextResponse } from "next/server";
import type { WorkoutType } from "@/lib/fitness";
import { getRequestStorage } from "@/lib/storage/request";
import { localDateString } from "@/lib/date";
import { appleSyncSchema } from "@/lib/schemas/fitness";

export async function POST(request: NextRequest) {
  try {
    let raw: unknown = {};
    try {
      raw = await request.json();
    } catch {
      // If JSON parsing fails, try form data or just use defaults
      raw = {};
    }

    const parsed = appleSyncSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }
    const body = parsed.data as Record<string, any>;

    // Auto-fill date if missing — always use today
    const date = body.date || localDateString();

    const storage = await getRequestStorage();
    const id = await storage.createOrUpdateFitness({
      date,
      steps: Number(body.steps) || 0,
      activeCalories: Number(body.activeCalories) || 0,
      restingCalories: Number(body.restingCalories) || 0,
      workouts: Array.isArray(body.workouts)
        ? body.workouts.map((w: any) => ({
            type: (w?.type ?? "Other") as WorkoutType,
            duration: Number(w?.duration) || 0,
            calories: Number(w?.calories) || 0,
            avgHeartRate: w?.avgHeartRate ? Number(w.avgHeartRate) : undefined,
            maxHeartRate: w?.maxHeartRate ? Number(w.maxHeartRate) : undefined,
          }))
        : [],
      moveRingPercent: Number(body.moveRingPercent) || 0,
      exerciseRingPercent: Number(body.exerciseRingPercent) || 0,
      standRingPercent: Number(body.standRingPercent) || 0,
      vo2Max: Number(body.vo2Max) || 0,
    });

    return NextResponse.json({ id, synced: true, date, received: body });
  } catch (error) {
    console.error("Apple Health sync error:", error);
    return NextResponse.json({ error: "Failed to sync" }, { status: 500 });
  }
}

