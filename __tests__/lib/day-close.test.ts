import { describe, it, expect } from "vitest";
import { computeDayClose, type DayCloseInput } from "@/lib/day-close";

const base: DayCloseInput = {
  mealCount: 0,
  expectedMeals: 3,
  steps: 0,
  stepGoal: 10000,
  hasWorkout: false,
  moveRingPercent: 0,
  moodSet: false,
  journaled: false,
  windDownDone: false,
  pmRoutineDone: false,
};

describe("computeDayClose", () => {
  it("food ticks only when meal count reaches expected", () => {
    expect(computeDayClose({ ...base, mealCount: 2 }).food).toBe(false);
    expect(computeDayClose({ ...base, mealCount: 3 }).food).toBe(true);
    expect(computeDayClose({ ...base, mealCount: 5 }).food).toBe(true);
  });
  it("move ticks on steps OR workout OR full move ring", () => {
    expect(computeDayClose({ ...base, steps: 10000 }).move).toBe(true);
    expect(computeDayClose({ ...base, hasWorkout: true }).move).toBe(true);
    expect(computeDayClose({ ...base, moveRingPercent: 100 }).move).toBe(true);
    expect(computeDayClose({ ...base, steps: 9999, moveRingPercent: 99 }).move).toBe(false);
  });
  it("mind ticks on any of mood/journal/wind-down", () => {
    expect(computeDayClose({ ...base, moodSet: true }).mind).toBe(true);
    expect(computeDayClose({ ...base, journaled: true }).mind).toBe(true);
    expect(computeDayClose({ ...base, windDownDone: true }).mind).toBe(true);
    expect(computeDayClose(base).mind).toBe(false);
  });
  it("skin ticks ONLY on PM routine (AM alone is a half-state)", () => {
    expect(computeDayClose({ ...base, pmRoutineDone: true }).skin).toBe(true);
    expect(computeDayClose(base).skin).toBe(false);
  });
  it("closed is true only when all four tick", () => {
    const all = computeDayClose({
      ...base, mealCount: 3, steps: 10000, moodSet: true, pmRoutineDone: true,
    });
    expect(all).toEqual({ food: true, move: true, mind: true, skin: true, closed: true });
  });
  it("expectedMeals of 0 (fasting day) never blocks food", () => {
    expect(computeDayClose({ ...base, expectedMeals: 0 }).food).toBe(true);
  });
});
