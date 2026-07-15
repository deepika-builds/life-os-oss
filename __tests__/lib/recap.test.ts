import { describe, it, expect } from "vitest";
import { buildWeekRecap, type WeekRecapInput } from "@/lib/recap";
import { emptyNutrients } from "@/lib/constants";
import type { DailyNutritionLog, WeightEntry } from "@/lib/types";
import type { FitnessEntry, Workout } from "@/lib/fitness";
import type { WellnessEntry, MoodScore, MoodTag } from "@/lib/wellness";
import type { SkincareEntry } from "@/lib/skincare";
import type { CycleEntry } from "@/lib/cycle";

// ── Fixtures ──────────────────────────────────────────────────────────────
// Week under test: Mon 2026-07-06 .. Sun 2026-07-12, "today" = 2026-07-15
// (a past, fully closed week) unless a test overrides it.

const START = "2026-07-06";
const END = "2026-07-12";
const TODAY = "2026-07-15";

let nextId = 1;

function baseInput(overrides: Partial<WeekRecapInput> = {}): WeekRecapInput {
  return {
    start: START,
    end: END,
    today: TODAY,
    meals: [],
    fitness: [],
    wellness: [],
    skincare: [],
    cycles: [],
    weights: [],
    targets: null,
    ...overrides,
  };
}

function meal(date: string, calories: number, protein: number): DailyNutritionLog {
  return {
    id: `m${nextId++}`,
    date,
    mealType: "Lunch",
    inputMethod: "Manual",
    nutrients: { ...emptyNutrients(), calories, protein },
  };
}

function fitnessEntry(
  date: string,
  steps: number,
  workouts: Workout[] = []
): FitnessEntry {
  return {
    id: `f${nextId++}`,
    date,
    steps,
    activeCalories: 0,
    restingCalories: 0,
    workouts,
    moveRingPercent: 0,
    exerciseRingPercent: 0,
    standRingPercent: 0,
    vo2Max: 0,
  };
}

const walk: Workout = { type: "Walk", duration: 30, calories: 120 };

function wellnessEntry(
  date: string,
  moodScore: MoodScore | "",
  moodTags: MoodTag[] = []
): WellnessEntry {
  return {
    id: `w${nextId++}`,
    date,
    time: "09:00",
    moodScore,
    moodTags,
    journalEntry: "",
    journalPrompt: "",
    meditationDone: false,
    meditationDuration: 0,
    meditationType: "",
    cyclePhase: "",
  };
}

function skinEntry(date: string, amDone: boolean, pmDone: boolean): SkincareEntry {
  return {
    id: `s${nextId++}`,
    date,
    amDone,
    amProducts: [],
    pmDone,
    pmProducts: [],
    skinNotes: "",
  };
}

function weightEntry(date: string, weightKg: number): WeightEntry {
  return { id: `wt${nextId++}`, date, weightKg };
}

function cycleEntry(overrides: Partial<CycleEntry> = {}): CycleEntry {
  return {
    id: `c${nextId++}`,
    cycleNumber: 1,
    periodStart: "",
    periodEnd: null,
    periodLength: 0,
    cycleLength: 0,
    currentPhase: "",
    symptoms: [],
    notes: "",
    ...overrides,
  };
}

// Most-recent-first, like getCycleEntries (sorted by Period Start descending).
// Open current cycle started Jul 1; one completed 28-day cycle before it.
function standardCycles(): CycleEntry[] {
  return [
    cycleEntry({
      cycleNumber: 2,
      periodStart: "2026-07-01",
      periodEnd: "2026-07-04",
      periodLength: 4,
    }),
    cycleEntry({
      cycleNumber: 1,
      periodStart: "2026-06-03",
      periodEnd: "2026-06-06",
      periodLength: 4,
      cycleLength: 28,
    }),
  ];
}

// ── All-empty window ──────────────────────────────────────────────────────

describe("buildWeekRecap — empty everything", () => {
  it("returns every domain null when no inputs have any data", () => {
    const recap = buildWeekRecap(baseInput());
    expect(recap).toEqual({
      start: START,
      end: END,
      food: null,
      move: null,
      mind: null,
      skin: null,
      cycle: null,
      weight: null,
    });
  });

  it("echoes start and end so all UI copy can derive from the payload", () => {
    const recap = buildWeekRecap(baseInput({ start: "2026-06-29", end: "2026-07-05" }));
    expect(recap.start).toBe("2026-06-29");
    expect(recap.end).toBe("2026-07-05");
  });
});

// ── Food ──────────────────────────────────────────────────────────────────

describe("buildWeekRecap — food", () => {
  it("is null when 0 days logged in the window", () => {
    const recap = buildWeekRecap(
      baseInput({ meals: [meal("2026-07-05", 500, 25), meal("2026-07-13", 400, 20)] })
    );
    expect(recap.food).toBeNull();
  });

  it("averages over logged days ONLY, not diluted by unlogged days", () => {
    const recap = buildWeekRecap(
      baseInput({
        meals: [
          meal("2026-07-06", 400, 20),
          meal("2026-07-06", 300, 15), // same day: sums into one logged day
          meal("2026-07-08", 500, 25),
        ],
      })
    );
    expect(recap.food).toEqual({
      daysLogged: 2,
      avgKcal: 600, // (700 + 500) / 2 — NOT /7
      avgProtein: 30, // (35 + 25) / 2
      proteinTarget: null,
    });
  });

  it("filters meals to the window lexicographically (inclusive edges)", () => {
    const recap = buildWeekRecap(
      baseInput({
        meals: [
          meal("2026-07-05", 900, 90), // day before start — out
          meal("2026-07-06", 400, 20), // start — in
          meal("2026-07-12", 600, 30), // end — in
          meal("2026-07-13", 900, 90), // day after end — out
        ],
      })
    );
    expect(recap.food!.daysLogged).toBe(2);
    expect(recap.food!.avgKcal).toBe(500);
  });

  it("passes proteinTarget through from targets", () => {
    const recap = buildWeekRecap(
      baseInput({
        meals: [meal("2026-07-06", 400, 20)],
        targets: { ...emptyNutrients(), protein: 100 },
      })
    );
    expect(recap.food!.proteinTarget).toBe(100);
  });
});

// ── Move ──────────────────────────────────────────────────────────────────

describe("buildWeekRecap — move", () => {
  it("is null when no fitness entries fall in the window", () => {
    const recap = buildWeekRecap(
      baseInput({ fitness: [fitnessEntry("2026-07-05", 8000)] })
    );
    expect(recap.move).toBeNull();
  });

  it("sums steps and workouts over window entries only", () => {
    const recap = buildWeekRecap(
      baseInput({
        fitness: [
          fitnessEntry("2026-07-05", 9999, [walk]), // out of window
          fitnessEntry("2026-07-06", 8000, [walk, { ...walk, type: "Gym" }]),
          fitnessEntry("2026-07-08", 6000),
          fitnessEntry("2026-07-12", 4000, [walk]),
        ],
      })
    );
    expect(recap.move).toEqual({ totalSteps: 18000, daysWithData: 3, workouts: 3 });
  });
});

// ── Mind ──────────────────────────────────────────────────────────────────

describe("buildWeekRecap — mind", () => {
  it("is null when the window has NO wellness entries at all", () => {
    const recap = buildWeekRecap(
      baseInput({ wellness: [wellnessEntry("2026-07-04", "4")] })
    );
    expect(recap.mind).toBeNull();
  });

  it("entries exist but none scored → moodAvg null, moodCount 0, NOT domain null", () => {
    const recap = buildWeekRecap(
      baseInput({
        wellness: [
          wellnessEntry("2026-07-07", "", ["Calm"]),
          wellnessEntry("2026-07-09", "", ["Calm", "Tired"]),
        ],
      })
    );
    expect(recap.mind).toEqual({
      moodAvg: null,
      moodCount: 0,
      topTags: ["Calm", "Tired"],
    });
  });

  it("averages mood over scored entries only", () => {
    const recap = buildWeekRecap(
      baseInput({
        wellness: [
          wellnessEntry("2026-07-06", "4"),
          wellnessEntry("2026-07-08", "5"),
          wellnessEntry("2026-07-10", ""), // unscored — excluded from avg
        ],
      })
    );
    expect(recap.mind!.moodAvg).toBe(4.5);
    expect(recap.mind!.moodCount).toBe(2);
  });

  it("rounds moodAvg to one decimal", () => {
    const recap = buildWeekRecap(
      baseInput({
        wellness: [
          wellnessEntry("2026-07-06", "3"),
          wellnessEntry("2026-07-07", "4"),
          wellnessEntry("2026-07-08", "3"),
        ],
      })
    );
    expect(recap.mind!.moodAvg).toBe(3.3); // 10/3 = 3.333…
  });

  it("caps topTags at 2 and breaks ties deterministically (count desc, then A→Z)", () => {
    const recap = buildWeekRecap(
      baseInput({
        wellness: [
          wellnessEntry("2026-07-06", "3", ["Happy", "Calm"]),
          wellnessEntry("2026-07-07", "3", ["Calm", "Happy"]),
          wellnessEntry("2026-07-08", "3", ["Tired"]),
        ],
      })
    );
    expect(recap.mind!.topTags).toEqual(["Calm", "Happy"]);
  });

  it("returns empty topTags when no entry has tags", () => {
    const recap = buildWeekRecap(
      baseInput({ wellness: [wellnessEntry("2026-07-06", "4")] })
    );
    expect(recap.mind!.topTags).toEqual([]);
  });
});

// ── Skin ──────────────────────────────────────────────────────────────────

describe("buildWeekRecap — skin", () => {
  it("is null when zero skincare entries fall in the window", () => {
    const recap = buildWeekRecap(
      baseInput({ skincare: [skinEntry("2026-07-04", true, true)] })
    );
    expect(recap.skin).toBeNull();
  });

  it("counts only days whose entry has AM or PM actually done", () => {
    const recap = buildWeekRecap(
      baseInput({
        skincare: [
          skinEntry("2026-07-06", true, false), // AM only — counts
          skinEntry("2026-07-07", false, false), // neither — does NOT count
          skinEntry("2026-07-08", false, true), // PM only — counts
        ],
      })
    );
    expect(recap.skin).toEqual({ routineDays: 2 });
  });

  it("entries exist but none done → routineDays 0, NOT domain null", () => {
    const recap = buildWeekRecap(
      baseInput({
        skincare: [skinEntry("2026-07-06", false, false), skinEntry("2026-07-09", false, false)],
      })
    );
    expect(recap.skin).toEqual({ routineDays: 0 });
  });

  it("counts a day once even with multiple done entries on the same date", () => {
    const recap = buildWeekRecap(
      baseInput({
        skincare: [skinEntry("2026-07-06", true, false), skinEntry("2026-07-06", false, true)],
      })
    );
    expect(recap.skin).toEqual({ routineDays: 1 });
  });
});

// ── Weight ────────────────────────────────────────────────────────────────

describe("buildWeekRecap — weight", () => {
  it("is null with fewer than 2 entries in the window", () => {
    expect(buildWeekRecap(baseInput()).weight).toBeNull();
    expect(
      buildWeekRecap(baseInput({ weights: [weightEntry("2026-07-06", 72)] })).weight
    ).toBeNull();
    // Two entries but only one inside the window → still null.
    expect(
      buildWeekRecap(
        baseInput({ weights: [weightEntry("2026-07-05", 73), weightEntry("2026-07-06", 72)] })
      ).weight
    ).toBeNull();
  });

  it("delta is last minus first BY DATE, regardless of input order", () => {
    const recap = buildWeekRecap(
      baseInput({
        weights: [
          weightEntry("2026-07-12", 71.2), // deliberately unsorted
          weightEntry("2026-07-06", 72.0),
          weightEntry("2026-07-09", 71.6),
        ],
      })
    );
    expect(recap.weight).toEqual({ deltaKg: -0.8, count: 3 });
  });
});

// ── Cycle ─────────────────────────────────────────────────────────────────

describe("buildWeekRecap — cycle", () => {
  it("is null when there is no cycle data", () => {
    expect(buildWeekRecap(baseInput()).cycle).toBeNull();
    // An entry with no periodStart is not usable data either.
    expect(
      buildWeekRecap(baseInput({ cycles: [cycleEntry({ periodStart: "" })] })).cycle
    ).toBeNull();
  });

  it("evaluates phase at the week END for a fully past week", () => {
    // Cycle started Jul 1, periodLength 4, avg cycleLength 28:
    // phases → Menstrual 1-4, Follicular 5-11, Ovulation 12-13, Luteal 14-28.
    // evalDate = min(Jul 12, Jul 15) = Jul 12 → cycle day 12 → Ovulation day 1.
    const recap = buildWeekRecap(baseInput({ cycles: standardCycles() }));
    expect(recap.cycle).toEqual({
      phaseWord: "Ovulation",
      phaseDay: 1,
      periodDaysInWeek: 0, // bleed Jul 1-4 predates window Jul 6-12
    });
  });

  it("evaluates phase at TODAY when the week is still in progress", () => {
    // Week Jul 13-19, today Jul 15 → evalDate Jul 15 → cycle day 15 → Luteal day 2.
    const recap = buildWeekRecap(
      baseInput({ start: "2026-07-13", end: "2026-07-19", cycles: standardCycles() })
    );
    expect(recap.cycle!.phaseWord).toBe("Luteal");
    expect(recap.cycle!.phaseDay).toBe(2);
  });

  it("counts period days straddling the week's start edge", () => {
    // Bleed Jul 4-8 vs window Jul 6-12 → Jul 6,7,8 = 3 days.
    const cycles = [
      cycleEntry({
        periodStart: "2026-07-04",
        periodEnd: "2026-07-08",
        periodLength: 5,
      }),
      cycleEntry({
        periodStart: "2026-06-06",
        periodEnd: "2026-06-09",
        periodLength: 4,
        cycleLength: 28,
      }),
    ];
    const recap = buildWeekRecap(baseInput({ cycles }));
    expect(recap.cycle!.periodDaysInWeek).toBe(3);
  });

  it("counts period days of a CLOSED period straddling the week's END edge", () => {
    // Closed bleed Jul 10-14 vs window Jul 6-12 → Jul 10, 11, 12 = 3 days;
    // Jul 13-14 fall outside the window and must not count.
    const cycles = [
      cycleEntry({
        periodStart: "2026-07-10",
        periodEnd: "2026-07-14",
        periodLength: 5,
      }),
      cycleEntry({
        periodStart: "2026-06-12",
        periodEnd: "2026-06-15",
        periodLength: 4,
        cycleLength: 28,
      }),
    ];
    const recap = buildWeekRecap(baseInput({ cycles }));
    expect(recap.cycle!.periodDaysInWeek).toBe(3);
  });

  it("runs an OPEN period only through min(end, today), not the whole window", () => {
    // Open period started Mon Jul 13; week Jul 13-19; today Jul 15
    // → bleed days counted: Jul 13, 14, 15 = 3 (not 7).
    const cycles = [
      cycleEntry({ periodStart: "2026-07-13", periodEnd: null }),
      cycleEntry({
        periodStart: "2026-06-10",
        periodEnd: "2026-06-13",
        periodLength: 4,
        cycleLength: 33,
      }),
    ];
    const recap = buildWeekRecap(
      baseInput({ start: "2026-07-13", end: "2026-07-19", cycles })
    );
    expect(recap.cycle!.periodDaysInWeek).toBe(3);
    // And the phase is evaluated on the new cycle: day 3 of the period.
    expect(recap.cycle!.phaseWord).toBe("Menstrual");
    expect(recap.cycle!.phaseDay).toBe(3);
  });

  it("anchors a PAST week to the cycle in effect then, not a newer cycle", () => {
    // A new cycle started Jul 13, but the recap window is Jul 6-12: the phase
    // must come from the previous cycle (started Jun 10, length 33 → day 33
    // on Jul 12 = Luteal), not day <1 of the not-yet-started cycle.
    const cycles = [
      cycleEntry({ periodStart: "2026-07-13", periodEnd: null }),
      cycleEntry({
        periodStart: "2026-06-10",
        periodEnd: "2026-06-13",
        periodLength: 4,
        cycleLength: 33,
      }),
    ];
    const recap = buildWeekRecap(baseInput({ cycles }));
    expect(recap.cycle!.phaseWord).toBe("Luteal");
    expect(recap.cycle!.periodDaysInWeek).toBe(0);
  });
});
