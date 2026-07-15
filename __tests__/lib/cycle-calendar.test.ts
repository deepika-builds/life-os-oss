import { describe, it, expect } from "vitest";
import { monthGrid } from "@/lib/cycle-calendar";
import type { Prediction } from "@/lib/cycle-calendar";

// Entries are newest-first, mirroring the real getCycleEntries sort
// (verified in lib/cycle.ts's Notion query + the Supabase adapter's order
// clause — see the Task 1 commit message).
function entries(...list: { periodStart: string; periodEnd: string | null }[]) {
  return list;
}

describe("monthGrid", () => {
  it("always returns 42 cells", () => {
    expect(monthGrid(2026, 7, entries(), null, "2026-07-14")).toHaveLength(42);
    expect(monthGrid(2028, 2, entries(), null, "2028-02-01")).toHaveLength(42);
    expect(monthGrid(2026, 1, entries(), null, "2026-01-01")).toHaveLength(42);
  });

  it("July 2026 starts on Sunday Jun 28 (Sunday-start grid)", () => {
    const grid = monthGrid(2026, 7, entries(), null, "2026-07-14");
    expect(grid[0]).toMatchObject({ date: "2026-06-28", inMonth: false });
    // last cell = Jun 28 + 41 days
    expect(grid[41].date).toBe("2026-08-08");
    // first in-month cell is Jul 1
    expect(grid.find((c) => c.inMonth)?.date).toBe("2026-07-01");
  });

  it("shades a period spanning Jun 29 - Jul 2 correctly in both months' grids", () => {
    const cycle = entries({ periodStart: "2026-06-29", periodEnd: "2026-07-02" });

    const july = monthGrid(2026, 7, cycle, null, "2026-07-14");
    const jun29 = july.find((c) => c.date === "2026-06-29")!;
    const jun30 = july.find((c) => c.date === "2026-06-30")!;
    const jul1 = july.find((c) => c.date === "2026-07-01")!;
    const jul2 = july.find((c) => c.date === "2026-07-02")!;
    const jul3 = july.find((c) => c.date === "2026-07-03")!;
    expect(jun29.period).toBe(true);
    expect(jun30.period).toBe(true);
    expect(jul1).toMatchObject({ period: true, inMonth: true });
    expect(jul2).toMatchObject({ period: true, inMonth: true });
    expect(jul3.period).toBe(false);

    // June's grid runs May 31 .. Jul 11, so it also covers the Jul 1-2 tail.
    const june = monthGrid(2026, 6, cycle, null, "2026-07-14");
    expect(june.find((c) => c.date === "2026-06-29")).toMatchObject({
      period: true,
      inMonth: true,
    });
    expect(june.find((c) => c.date === "2026-06-30")).toMatchObject({
      period: true,
      inMonth: true,
    });
    expect(june.find((c) => c.date === "2026-07-01")).toMatchObject({
      period: true,
      inMonth: false,
    });
    expect(june.find((c) => c.date === "2026-07-02")).toMatchObject({
      period: true,
      inMonth: false,
    });
  });

  it("shades an open current period through today", () => {
    const cycle = entries({ periodStart: "2026-07-12", periodEnd: null });
    const grid = monthGrid(2026, 7, cycle, null, "2026-07-14");
    expect(grid.find((c) => c.date === "2026-07-11")?.period).toBe(false);
    expect(grid.find((c) => c.date === "2026-07-12")?.period).toBe(true);
    expect(grid.find((c) => c.date === "2026-07-13")?.period).toBe(true);
    expect(grid.find((c) => c.date === "2026-07-14")?.period).toBe(true);
    expect(grid.find((c) => c.date === "2026-07-15")?.period).toBe(false);
  });

  it("marks only the start day for an older (non-newest) open entry", () => {
    // Real data should never leave an older entry open, but the rule is
    // explicit in the spec — an open entry only extends to today when it's
    // entries[0] (the newest).
    const cycle = entries(
      { periodStart: "2026-07-10", periodEnd: "2026-07-12" },
      { periodStart: "2026-06-01", periodEnd: null }
    );
    const grid = monthGrid(2026, 6, cycle, null, "2026-07-14");
    expect(grid.find((c) => c.date === "2026-06-01")?.period).toBe(true);
    expect(grid.find((c) => c.date === "2026-06-02")?.period).toBe(false);
  });

  it("prediction overlapping a period yields period — period wins", () => {
    const cycle = entries({ periodStart: "2026-07-05", periodEnd: "2026-07-08" });
    const prediction: Prediction = { start: "2026-07-07", days: 5 }; // 07-07..07-11
    const grid = monthGrid(2026, 7, cycle, prediction, "2026-07-14");

    // Overlap days: period wins, predicted is suppressed.
    expect(grid.find((c) => c.date === "2026-07-07")).toMatchObject({
      period: true,
      predicted: false,
    });
    expect(grid.find((c) => c.date === "2026-07-08")).toMatchObject({
      period: true,
      predicted: false,
    });
    // Non-overlap predicted days.
    expect(grid.find((c) => c.date === "2026-07-09")).toMatchObject({
      period: false,
      predicted: true,
    });
    expect(grid.find((c) => c.date === "2026-07-10")).toMatchObject({
      period: false,
      predicted: true,
    });
    expect(grid.find((c) => c.date === "2026-07-11")).toMatchObject({
      period: false,
      predicted: true,
    });
    expect(grid.find((c) => c.date === "2026-07-12")).toMatchObject({
      period: false,
      predicted: false,
    });
  });

  it("pins prediction.days = 0 to zero predicted cells", () => {
    // A degenerate prediction window (e.g. periodLength unknown/0) must not
    // shade any cell — this pins existing behaviour, not a fix: predictionEnd
    // = start + (0 - 1) days = the day BEFORE start, so the start..end range
    // is empty and the `dateStr <= predictionEnd` check never passes.
    const prediction: Prediction = { start: "2026-07-20", days: 0 };
    const grid = monthGrid(2026, 7, entries(), prediction, "2026-07-14");
    expect(grid.filter((c) => c.predicted)).toHaveLength(0);
  });

  it("leap Feb 2028 grid includes Feb 29 and stays 42 cells", () => {
    const grid = monthGrid(2028, 2, entries(), null, "2028-02-01");
    expect(grid).toHaveLength(42);
    expect(grid[0].date).toBe("2028-01-30"); // Sunday on/before Feb 1 (a Tuesday)
    const feb29 = grid.find((c) => c.date === "2028-02-29");
    expect(feb29).toMatchObject({ inMonth: true });
  });

  it("flags exactly the today cell when todayStr falls within the grid", () => {
    const grid = monthGrid(2026, 7, entries(), null, "2026-07-14");
    const todayCells = grid.filter((c) => c.today);
    expect(todayCells).toHaveLength(1);
    expect(todayCells[0].date).toBe("2026-07-14");
  });

  it("flags no cell as today when todayStr falls outside the grid", () => {
    const grid = monthGrid(2026, 1, entries(), null, "2026-07-14");
    expect(grid.some((c) => c.today)).toBe(false);
  });
});
