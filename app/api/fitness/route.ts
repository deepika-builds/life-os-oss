import { NextRequest, NextResponse } from "next/server";
import { getTodayFitness, getWeekFitness, createOrUpdateFitness } from "@/lib/fitness";
import type { WorkoutType } from "@/lib/fitness";

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const date = searchParams.get("date") ?? new Date().toISOString().split("T")[0];

    // Calculate 7 days ago for week data
    const weekStart = new Date(date);
    weekStart.setDate(weekStart.getDate() - 6);
    const weekStartDate = weekStart.toISOString().split("T")[0];

    const [today, week] = await Promise.all([
      getTodayFitness(date),
      getWeekFitness(weekStartDate),
    ]);

    return NextResponse.json({ today, week });
  } catch (error) {
    console.error("Fitness GET error:", error);
    return NextResponse.json({ error: "Failed to fetch fitness data" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const date = body.date ?? new Date().toISOString().split("T")[0];

    const id = await createOrUpdateFitness({
      date,
      steps: body.steps ?? 0,
      activeCalories: body.activeCalories ?? 0,
      restingCalories: body.restingCalories ?? 0,
      workouts: (body.workouts ?? []).map((w: { type: WorkoutType; duration: number; calories: number; avgHeartRate?: number; maxHeartRate?: number }) => ({
        type: w.type ?? "Other",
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

    return NextResponse.json({ id });
  } catch (error) {
    console.error("Fitness POST error:", error);
    return NextResponse.json({ error: "Failed to save fitness data" }, { status: 500 });
  }
}
