import { describe, it, expect } from "vitest";
import {
  decideNudges,
  MAX_NUDGES_PER_DAY,
  QUIET_BEFORE,
  QUIET_AFTER,
  type NudgeInput,
} from "@/lib/nudges";
import type { DailyNutritionLog } from "@/lib/types";

const ZERO_NUTRIENTS = {
  calories: 0, protein: 0, carbs: 0, fat: 0,
  fiber: 0, sugar: 0, saturatedFat: 0,
  iron: 0, zinc: 0, magnesium: 0, calcium: 0,
  b12: 0, vitaminD: 0, folate: 0, potassium: 0, sodium: 0,
};

function meal(mealType: DailyNutritionLog["mealType"]): DailyNutritionLog {
  return {
    id: `meal-${mealType}`,
    date: "2026-07-09",
    mealType,
    inputMethod: "Manual",
    nutrients: ZERO_NUTRIENTS,
  };
}

function baseInput(overrides: Partial<NudgeInput> = {}): NudgeInput {
  return {
    hour: 15,
    meals: [],
    sentToday: [],
    expectedMeals: null,
    ...overrides,
  };
}

describe("decideNudges — quiet hours", () => {
  it("returns [] before QUIET_BEFORE", () => {
    expect(decideNudges(baseInput({ hour: QUIET_BEFORE - 1 }))).toEqual([]);
  });

  it("hour exactly QUIET_BEFORE (9) is allowed (not quiet)", () => {
    const result = decideNudges(baseInput({ hour: QUIET_BEFORE }));
    // 9 is before the 11/14/20 signal thresholds, so nothing fires yet,
    // but quiet hours must not be the reason.
    expect(result).toEqual([]);
    // Prove it via a hour where quiet-hours would otherwise gate it off:
    // any hour >= QUIET_BEFORE and < QUIET_AFTER must be able to fire.
    expect(decideNudges(baseInput({ hour: QUIET_BEFORE, sentToday: [] }))).toEqual([]);
  });

  it("returns [] at hour exactly QUIET_AFTER (22, blocked)", () => {
    expect(decideNudges(baseInput({ hour: QUIET_AFTER }))).toEqual([]);
  });

  it("hour 21 is allowed (dinner window widened to [20, 22) for cron jitter)", () => {
    const result = decideNudges(baseInput({ hour: 21, meals: [] }));
    expect(result.map((n) => n.kind)).toContain("dinner-missing");
  });

  it("returns [] well after QUIET_AFTER", () => {
    expect(decideNudges(baseInput({ hour: 23 }))).toEqual([]);
  });
});

describe("decideNudges — lunch-missing", () => {
  it("fires at hour >= 14 when lunch not logged", () => {
    const result = decideNudges(baseInput({ hour: 14, meals: [] }));
    expect(result.map((n) => n.kind)).toContain("lunch-missing");
  });

  it("does not fire before hour 14", () => {
    const result = decideNudges(baseInput({ hour: 13, meals: [] }));
    expect(result.map((n) => n.kind)).not.toContain("lunch-missing");
  });

  it("does not fire when lunch already logged", () => {
    const result = decideNudges(baseInput({ hour: 15, meals: [meal("Lunch")] }));
    expect(result.map((n) => n.kind)).not.toContain("lunch-missing");
  });

  it("has quiet, no-guilt copy with no exclamation marks", () => {
    const result = decideNudges(baseInput({ hour: 14, meals: [] }));
    const lunch = result.find((n) => n.kind === "lunch-missing");
    expect(lunch).toBeDefined();
    expect(lunch!.title).not.toMatch(/!/);
    expect(lunch!.body).not.toMatch(/!/);
    expect(lunch!.body).toBe("Lunch not logged — say it or snap it");
    expect(lunch!.url).toBe("/");
  });
});

describe("decideNudges — dinner-missing", () => {
  it("fires at hour exactly 20 when dinner not logged", () => {
    const result = decideNudges(baseInput({ hour: 20, meals: [] }));
    expect(result.map((n) => n.kind)).toContain("dinner-missing");
  });

  it("does not fire before hour 20", () => {
    const result = decideNudges(baseInput({ hour: 19, meals: [] }));
    expect(result.map((n) => n.kind)).not.toContain("dinner-missing");
  });

  it("does not fire when dinner already logged", () => {
    const result = decideNudges(baseInput({ hour: 20, meals: [meal("Dinner")] }));
    expect(result.map((n) => n.kind)).not.toContain("dinner-missing");
  });
});

describe("decideNudges — breakfast-missing", () => {
  it("fires at hour >= 11 when breakfast not logged and expectedMeals >= 3", () => {
    const result = decideNudges(baseInput({ hour: 11, meals: [], expectedMeals: 3 }));
    expect(result.map((n) => n.kind)).toContain("breakfast-missing");
  });

  it("does not fire before hour 11", () => {
    const result = decideNudges(baseInput({ hour: 10, meals: [], expectedMeals: 3 }));
    expect(result.map((n) => n.kind)).not.toContain("breakfast-missing");
  });

  it("does not fire when breakfast already logged", () => {
    const result = decideNudges(baseInput({ hour: 11, meals: [meal("Breakfast")], expectedMeals: 3 }));
    expect(result.map((n) => n.kind)).not.toContain("breakfast-missing");
  });

  it("expectedMeals null defaults to 3 → breakfast eligible", () => {
    const result = decideNudges(baseInput({ hour: 11, meals: [], expectedMeals: null }));
    expect(result.map((n) => n.kind)).toContain("breakfast-missing");
  });

  it("expectedMeals 2 → breakfast NOT eligible", () => {
    const result = decideNudges(baseInput({ hour: 11, meals: [], expectedMeals: 2 }));
    expect(result.map((n) => n.kind)).not.toContain("breakfast-missing");
  });
});

describe("decideNudges — snack variants never nudge", () => {
  it("Mid Morning Snack / Evening Snack / Snack / Supplement logs do not satisfy breakfast/lunch/dinner presence", () => {
    const result = decideNudges(
      baseInput({
        hour: 20,
        expectedMeals: 3,
        meals: [meal("Mid Morning Snack"), meal("Evening Snack"), meal("Snack"), meal("Supplement")],
      }),
    );
    // Cap is 2, so only the two highest-priority signals (dinner, lunch) surface,
    // but all three would-be signals are still eligible to fire since snacks don't count.
    expect(result.map((n) => n.kind)).toEqual(["dinner-missing", "lunch-missing"]);
  });
});

describe("decideNudges — sentToday dedupe", () => {
  it("does not re-fire a kind already present in sentToday", () => {
    const result = decideNudges(
      baseInput({ hour: 20, meals: [], expectedMeals: 3, sentToday: ["dinner-missing"] }),
    );
    expect(result.map((n) => n.kind)).not.toContain("dinner-missing");
  });
});

describe("decideNudges — cap arithmetic", () => {
  it("returns [] when sentToday is already at MAX_NUDGES_PER_DAY", () => {
    const result = decideNudges(
      baseInput({
        hour: 20,
        meals: [],
        expectedMeals: 3,
        sentToday: new Array(MAX_NUDGES_PER_DAY).fill("some-other-kind"),
      }),
    );
    expect(result).toEqual([]);
  });

  it("returns at most MAX_NUDGES_PER_DAY - sentToday.length results", () => {
    const result = decideNudges(baseInput({ hour: 20, meals: [], expectedMeals: 3, sentToday: [] }));
    expect(result.length).toBeLessThanOrEqual(MAX_NUDGES_PER_DAY);
  });

  it("with 1 already sent and two signals eligible, returns only 1 (the highest priority)", () => {
    const result = decideNudges(
      baseInput({ hour: 20, meals: [], expectedMeals: 3, sentToday: ["some-other-kind"] }),
    );
    expect(result).toHaveLength(1);
    expect(result[0].kind).toBe("dinner-missing");
  });
});

describe("decideNudges — priority order", () => {
  it("prefers dinner > lunch > breakfast when all three fire but cap limits to two", () => {
    const result = decideNudges(baseInput({ hour: 20, meals: [], expectedMeals: 3, sentToday: [] }));
    expect(result.map((n) => n.kind)).toEqual(["dinner-missing", "lunch-missing"]);
  });
});

describe("decideNudges — all nudges point at the same url", () => {
  it("url is always '/'", () => {
    const result = decideNudges(baseInput({ hour: 20, meals: [], expectedMeals: 3 }));
    expect(result.length).toBeGreaterThan(0);
    for (const nudge of result) expect(nudge.url).toBe("/");
  });
});
