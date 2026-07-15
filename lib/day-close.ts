export interface DayCloseInput {
  mealCount: number;
  expectedMeals: number;
  steps: number;
  stepGoal: number;
  hasWorkout: boolean;
  moveRingPercent: number;
  moodSet: boolean;
  journaled: boolean;
  windDownDone: boolean;
  pmRoutineDone: boolean;
}

export interface DayCloseResult {
  food: boolean;
  move: boolean;
  mind: boolean;
  skin: boolean;
  closed: boolean;
}

/**
 * Per-domain "closed" ticks (design spec §5.1 / §6.1). Pure — no I/O.
 * An unclosed day costs nothing; this only decides whether each card shows a tick.
 */
export function computeDayClose(i: DayCloseInput): DayCloseResult {
  const food = i.mealCount >= i.expectedMeals; // expectedMeals 0 → always true (fasting day)
  const move = i.steps >= i.stepGoal || i.hasWorkout || i.moveRingPercent >= 100;
  const mind = i.moodSet || i.journaled || i.windDownDone;
  const skin = i.pmRoutineDone; // AM alone does NOT tick
  return { food, move, mind, skin, closed: food && move && mind && skin };
}
