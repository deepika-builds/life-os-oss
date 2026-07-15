import { describe, it, expect } from "vitest";
import {
  buildFitnessProperties,
  removeWorkout,
  type FitnessEntry,
  type Workout,
} from "@/lib/fitness";

function makeEntry(workouts: Workout[]): FitnessEntry {
  return {
    id: "abc123",
    date: "2026-07-08",
    steps: 8500,
    activeCalories: 420,
    restingCalories: 1600,
    workouts,
    moveRingPercent: 85,
    exerciseRingPercent: 60,
    standRingPercent: 100,
    vo2Max: 42.3,
  };
}

describe("removeWorkout", () => {
  it("removes exactly the workout at the given index", () => {
    const workouts: Workout[] = [
      { type: "Walk", duration: 30, calories: 120 },
      { type: "Run", duration: 20, calories: 250 },
      { type: "Yoga", duration: 45, calories: 90 },
    ];
    const entry = makeEntry(workouts);

    const result = removeWorkout(entry, 1);

    expect(result.workouts).toEqual([
      { type: "Walk", duration: 30, calories: 120 },
      { type: "Yoga", duration: 45, calories: 90 },
    ]);
  });

  it("preserves the order of the remaining workouts", () => {
    const workouts: Workout[] = [
      { type: "Walk", duration: 30, calories: 120 },
      { type: "Run", duration: 20, calories: 250 },
      { type: "Yoga", duration: 45, calories: 90 },
      { type: "Gym", duration: 60, calories: 400 },
    ];
    const entry = makeEntry(workouts);

    const result = removeWorkout(entry, 0);

    expect(result.workouts.map((w) => w.type)).toEqual(["Run", "Yoga", "Gym"]);
  });

  it("leaves steps, calories, and rings untouched", () => {
    const entry = makeEntry([{ type: "Walk", duration: 30, calories: 120 }]);

    const result = removeWorkout(entry, 0);

    expect(result.steps).toBe(entry.steps);
    expect(result.activeCalories).toBe(entry.activeCalories);
    expect(result.restingCalories).toBe(entry.restingCalories);
    expect(result.moveRingPercent).toBe(entry.moveRingPercent);
    expect(result.exerciseRingPercent).toBe(entry.exerciseRingPercent);
    expect(result.standRingPercent).toBe(entry.standRingPercent);
    expect(result.vo2Max).toBe(entry.vo2Max);
  });

  it("does not mutate the original entry", () => {
    const workouts: Workout[] = [
      { type: "Walk", duration: 30, calories: 120 },
      { type: "Run", duration: 20, calories: 250 },
    ];
    const entry = makeEntry(workouts);

    removeWorkout(entry, 0);

    expect(entry.workouts).toHaveLength(2);
  });

  it("returns an empty workouts array when removing the only workout", () => {
    const entry = makeEntry([{ type: "Walk", duration: 30, calories: 120 }]);

    const result = removeWorkout(entry, 0);

    expect(result.workouts).toEqual([]);
  });
});

describe("buildFitnessProperties", () => {
  // FitnessEntry is structurally assignable to Omit<FitnessEntry, "id">.
  const data = makeEntry([]);

  it("clears the dedicated workout fields on update when workouts is empty", () => {
    const props = buildFitnessProperties({ ...data, workouts: [] }, "update");

    expect(props["Workout Type"]).toEqual({ select: null });
    expect(props["Workout Duration (min)"]).toEqual({ number: null });
    expect(props["Avg Heart Rate"]).toEqual({ number: null });
    expect(props["Max Heart Rate"]).toEqual({ number: null });
  });

  it("omits the workout fields on create when workouts is empty", () => {
    const props = buildFitnessProperties({ ...data, workouts: [] }, "create");

    expect(props).not.toHaveProperty("Workout Type");
    expect(props).not.toHaveProperty("Workout Duration (min)");
    expect(props).not.toHaveProperty("Avg Heart Rate");
    expect(props).not.toHaveProperty("Max Heart Rate");
  });

  it("sets the first workout's fields (no null clears) when workouts remain", () => {
    const props = buildFitnessProperties(
      { ...data, workouts: [{ type: "Run", duration: 20, calories: 250, avgHeartRate: 140, maxHeartRate: 168 }] },
      "update"
    );

    expect(props["Workout Type"]).toEqual({ select: { name: "Run" } });
    expect(props["Workout Duration (min)"]).toEqual({ number: 20 });
    expect(props["Avg Heart Rate"]).toEqual({ number: 140 });
    expect(props["Max Heart Rate"]).toEqual({ number: 168 });
  });

  it("clears stale heart-rate fields on update when the new first workout has none", () => {
    const props = buildFitnessProperties(
      { ...data, workouts: [{ type: "Walk", duration: 30, calories: 120 }] },
      "update"
    );

    expect(props["Workout Type"]).toEqual({ select: { name: "Walk" } });
    expect(props["Avg Heart Rate"]).toEqual({ number: null });
    expect(props["Max Heart Rate"]).toEqual({ number: null });
  });
});
