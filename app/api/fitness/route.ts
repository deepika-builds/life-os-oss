import { NextRequest, NextResponse } from "next/server";
import type { WorkoutType } from "@/lib/fitness";
import { getRequestStorage } from "@/lib/storage/request";
import { localDateString } from "@/lib/date";
import { fitnessPostSchema } from "@/lib/schemas/fitness";

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const date = searchParams.get("date") ?? localDateString();

    // Calculate 7 days ago for week data
    const weekStart = new Date(date);
    weekStart.setDate(weekStart.getDate() - 6);
    const weekStartDate = localDateString(weekStart);

    const storage = await getRequestStorage();
    const [today, week] = await Promise.all([
      storage.getTodayFitness(date),
      storage.getWeekFitness(weekStartDate),
    ]);

    return NextResponse.json({ today, week });
  } catch (error) {
    console.error("Fitness GET error:", error);
    return NextResponse.json({ error: "Failed to fetch fitness data" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const json = await request.json().catch(() => null);
    const parsed = fitnessPostSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }
    const body = parsed.data;
    const date = body.date ?? localDateString();

    const storage = await getRequestStorage();
    const id = await storage.createOrUpdateFitness({
      date,
      steps: body.steps ?? 0,
      activeCalories: body.activeCalories ?? 0,
      restingCalories: body.restingCalories ?? 0,
      workouts: (body.workouts ?? []).map((w) => ({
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

    return NextResponse.json({ id });
  } catch (error) {
    console.error("Fitness POST error:", error);
    return NextResponse.json({ error: "Failed to save fitness data" }, { status: 500 });
  }
}
