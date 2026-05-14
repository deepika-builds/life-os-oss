import { NextRequest, NextResponse } from "next/server";
import { createOrUpdateFitness } from "@/lib/fitness";
import type { WorkoutType } from "@/lib/fitness";

export async function POST(request: NextRequest) {
  try {
    let body: any = {};
    try {
      body = await request.json();
    } catch {
      // If JSON parsing fails, try form data or just use defaults
      body = {};
    }

    // Auto-fill date if missing — always use today
    const date = body.date || new Date().toISOString().split("T")[0];

    const id = await createOrUpdateFitness({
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

// GET for testing — shows auth debug info
export async function GET(request: NextRequest) {
  const auth = request.headers.get("authorization");
  const expected = process.env.API_SECRET;
  return NextResponse.json({
    hasAuth: !!auth,
    authPrefix: auth?.substring(0, 10) + "...",
    secretConfigured: !!expected && expected !== "placeholder",
    secretPrefix: expected?.substring(0, 6) + "...",
    match: auth === `Bearer ${expected}`,
  });
}

