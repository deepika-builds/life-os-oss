import { NextRequest, NextResponse } from "next/server";
import { createOrUpdateFitness } from "@/lib/fitness";
import type { WorkoutType } from "@/lib/fitness";

// POST endpoint for Apple Health data from iOS Shortcut
// Protected by Bearer token (handled by existing middleware)
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    // Validate required fields
    if (!body.date) {
      return NextResponse.json({ error: "date is required (YYYY-MM-DD)" }, { status: 400 });
    }

    const id = await createOrUpdateFitness({
      date: body.date,
      steps: body.steps ?? 0,
      activeCalories: body.activeCalories ?? 0,
      restingCalories: body.restingCalories ?? 0,
      workouts: (body.workouts ?? []).map((w: { type: string; duration: number; calories: number; avgHeartRate?: number; maxHeartRate?: number }) => ({
        type: (w.type ?? "Other") as WorkoutType,
        duration: w.duration ?? 0,
        calories: w.calories ?? 0,
        avgHeartRate: w.avgHeartRate,
        maxHeartRate: w.maxHeartRate,
      })),
      moveRingPercent: body.moveRingPercent ?? 0,
      exerciseRingPercent: body.exerciseRingPercent ?? 0,
      standRingPercent: body.standRingPercent ?? 0,
      vo2Max: body.vo2Max ?? 0,
    });

    return NextResponse.json({ id, synced: true });
  } catch (error) {
    console.error("Apple Health sync error:", error);
    return NextResponse.json({ error: "Failed to sync Apple Health data" }, { status: 500 });
  }
}
