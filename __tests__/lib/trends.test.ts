import { describe, it, expect } from "vitest";
import { buildTrends } from "@/lib/trends";
import { emptyNutrients } from "@/lib/constants";
import type { DailyNutritionLog } from "@/lib/types";

// ── Fixtures ──────────────────────────────────────────────────────────────

let nextId = 1;
function meal(overrides: Partial<DailyNutritionLog> = {}): DailyNutritionLog {
  return {
    id: `m${nextId++}`,
    date: "2024-06-10",
    mealType: "Lunch",
    inputMethod: "Manual",
    nutrients: emptyNutrients(),
    ...overrides,
  };
}

function nutrients(calories: number, protein: number) {
  return { ...emptyNutrients(), calories, protein };
}

// ── days: zero-fill ──────────────────────────────────────────────────────

describe("buildTrends — days (zero-filled series)", () => {
  it("returns one entry per day in the range, inclusive of both ends", () => {
    const { days } = buildTrends([], "2024-06-01", "2024-06-07");
    expect(days).toHaveLength(7);
    expect(days[0]!.date).toBe("2024-06-01");
    expect(days[6]!.date).toBe("2024-06-07");
  });

  it("zero-fills unlogged days, including the first and last day of the range", () => {
    const { days } = buildTrends([], "2024-06-01", "2024-06-03");
    expect(days).toEqual([
      { date: "2024-06-01", kcal: 0, protein: 0 },
      { date: "2024-06-02", kcal: 0, protein: 0 },
      { date: "2024-06-03", kcal: 0, protein: 0 },
    ]);
  });

  it("sums nutrients for logged days and leaves the rest at zero", () => {
    const meals = [
      meal({ date: "2024-06-01", nutrients: nutrients(400, 20) }),
      meal({ date: "2024-06-01", nutrients: nutrients(300, 15) }),
      meal({ date: "2024-06-03", nutrients: nutrients(500, 25) }),
    ];
    const { days } = buildTrends(meals, "2024-06-01", "2024-06-03");
    expect(days).toEqual([
      { date: "2024-06-01", kcal: 700, protein: 35 },
      { date: "2024-06-02", kcal: 0, protein: 0 },
      { date: "2024-06-03", kcal: 500, protein: 25 },
    ]);
  });

  it("handles a single-day range", () => {
    const { days, totalDays } = buildTrends(
      [meal({ date: "2024-06-05", nutrients: nutrients(600, 30) })],
      "2024-06-05",
      "2024-06-05"
    );
    expect(days).toEqual([{ date: "2024-06-05", kcal: 600, protein: 30 }]);
    expect(totalDays).toBe(1);
  });

  it("ignores meals whose date falls outside the requested range", () => {
    const meals = [meal({ date: "2024-05-31", nutrients: nutrients(999, 99) })];
    const { days } = buildTrends(meals, "2024-06-01", "2024-06-02");
    expect(days.every((d) => d.kcal === 0)).toBe(true);
  });
});

// ── avg: logged days only ───────────────────────────────────────────────

describe("buildTrends — avg (over logged days only)", () => {
  it("averages over logged days, not the full range", () => {
    const meals = [
      meal({ date: "2024-06-01", nutrients: nutrients(1000, 50) }),
      meal({ date: "2024-06-03", nutrients: nutrients(2000, 100) }),
    ];
    // 7-day range, only 2 days logged. Avg must divide by 2, not 7.
    const { avg, loggedDays, totalDays } = buildTrends(meals, "2024-06-01", "2024-06-07");
    expect(loggedDays).toBe(2);
    expect(totalDays).toBe(7);
    expect(avg).toEqual({ kcal: 1500, protein: 75 });
  });

  it("returns zero avg and zero loggedDays for empty input", () => {
    const { avg, loggedDays } = buildTrends([], "2024-06-01", "2024-06-07");
    expect(avg).toEqual({ kcal: 0, protein: 0 });
    expect(loggedDays).toBe(0);
  });

  it("counts a day as logged once even with multiple meals that day", () => {
    const meals = [
      meal({ date: "2024-06-01", nutrients: nutrients(300, 10) }),
      meal({ date: "2024-06-01", nutrients: nutrients(300, 10) }),
    ];
    const { avg, loggedDays } = buildTrends(meals, "2024-06-01", "2024-06-02");
    expect(loggedDays).toBe(1);
    expect(avg).toEqual({ kcal: 600, protein: 20 });
  });
});

// ── topFoods: normalization + ordering ──────────────────────────────────

describe("buildTrends — topFoods", () => {
  it("merges meals under normalized names (plural/parenthetical variants)", () => {
    const meals = [
      meal({ date: "2024-06-01", name: "Dal", nutrients: nutrients(200, 10) }),
      meal({ date: "2024-06-02", name: "Dal (1 katori)", nutrients: nutrients(220, 12) }),
      meal({ date: "2024-06-03", name: "dal", nutrients: nutrients(180, 8) }),
    ];
    const { topFoods } = buildTrends(meals, "2024-06-01", "2024-06-03");
    expect(topFoods).toHaveLength(1);
    expect(topFoods[0]!.name).toBe("Dal"); // first-seen raw name is kept for display
    expect(topFoods[0]!.count).toBe(3);
  });

  it("computes avgKcal per normalized food", () => {
    const meals = [
      meal({ date: "2024-06-01", name: "Roti", nutrients: nutrients(100, 3) }),
      meal({ date: "2024-06-02", name: "Rotis", nutrients: nutrients(200, 3) }),
    ];
    const { topFoods } = buildTrends(meals, "2024-06-01", "2024-06-02");
    expect(topFoods[0]!.avgKcal).toBe(150);
  });

  it("orders by count descending", () => {
    const meals = [
      meal({ date: "2024-06-01", name: "Rice", nutrients: nutrients(300, 6) }),
      meal({ date: "2024-06-02", name: "Rice", nutrients: nutrients(300, 6) }),
      meal({ date: "2024-06-03", name: "Rice", nutrients: nutrients(300, 6) }),
      meal({ date: "2024-06-01", name: "Dosa", nutrients: nutrients(150, 4) }),
    ];
    const { topFoods } = buildTrends(meals, "2024-06-01", "2024-06-03");
    expect(topFoods.map((f) => f.name)).toEqual(["Rice", "Dosa"]);
  });

  it("caps at the top 8 foods", () => {
    const meals = Array.from({ length: 12 }, (_, i) =>
      meal({ date: "2024-06-01", name: `Food${i}`, nutrients: nutrients(100, 5) })
    );
    const { topFoods } = buildTrends(meals, "2024-06-01", "2024-06-01");
    expect(topFoods).toHaveLength(8);
  });

  it("returns an empty topFoods list for empty input", () => {
    const { topFoods } = buildTrends([], "2024-06-01", "2024-06-07");
    expect(topFoods).toEqual([]);
  });

  it("falls back to '(unnamed)' for meals with no name", () => {
    const meals = [meal({ date: "2024-06-01", name: undefined, nutrients: nutrients(300, 10) })];
    const { topFoods } = buildTrends(meals, "2024-06-01", "2024-06-01");
    expect(topFoods[0]!.name).toBe("(unnamed)");
  });
});

// ── empty input ──────────────────────────────────────────────────────────

describe("buildTrends — empty input", () => {
  it("still zero-fills the full day range with no meals at all", () => {
    const result = buildTrends([], "2024-06-01", "2024-06-30");
    expect(result.days).toHaveLength(30);
    expect(result.loggedDays).toBe(0);
    expect(result.totalDays).toBe(30);
    expect(result.avg).toEqual({ kcal: 0, protein: 0 });
    expect(result.topFoods).toEqual([]);
  });
});
