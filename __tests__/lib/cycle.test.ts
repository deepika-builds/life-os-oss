import { describe, it, expect, afterEach, vi } from "vitest";
import { calculateCycleStatus, getPhaseTips, typicalPeriodLength } from "@/lib/cycle";
import type { CycleEntry, CyclePhase } from "@/lib/cycle";

// ── Helpers ─────────────────────────────────────────────────────────────────

function entry(overrides: Partial<CycleEntry> = {}): CycleEntry {
  return {
    id: "e1",
    cycleNumber: 1,
    periodStart: "2024-01-01",
    periodEnd: null,
    periodLength: 5,
    cycleLength: 28,
    currentPhase: "",
    symptoms: [],
    notes: "",
    ...overrides,
  };
}

/** Set the fake "today" to noon UTC on the given date to avoid tz edge-cases. */
function setToday(dateStr: string) {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(`${dateStr}T12:00:00.000Z`));
}

afterEach(() => {
  vi.useRealTimers();
});

// ── calculateCycleStatus ─────────────────────────────────────────────────────

describe("calculateCycleStatus", () => {
  it("returns null for an empty entries array", () => {
    expect(calculateCycleStatus([])).toBeNull();
  });

  it("returns null when the current entry has no periodStart", () => {
    expect(calculateCycleStatus([entry({ periodStart: "" })])).toBeNull();
  });

  // ── cycleDay calculation ────────────────────────────────────────────────

  it("calculates cycleDay 1 on the day the period starts", () => {
    setToday("2024-01-01");
    const status = calculateCycleStatus([entry({ periodStart: "2024-01-01" })]);
    expect(status?.cycleDay).toBe(1);
  });

  it("calculates cycleDay correctly after 14 days", () => {
    setToday("2024-01-15");
    const status = calculateCycleStatus([entry({ periodStart: "2024-01-01" })]);
    expect(status?.cycleDay).toBe(15);
  });

  // ── phase identification ────────────────────────────────────────────────

  it("identifies Menstrual phase on day 1", () => {
    setToday("2024-01-01");
    const status = calculateCycleStatus([entry({ periodStart: "2024-01-01", periodLength: 5 })]);
    expect(status?.currentPhase).toBe("Menstrual");
  });

  it("identifies Menstrual phase on the last day of the period", () => {
    setToday("2024-01-05");
    const status = calculateCycleStatus([entry({ periodStart: "2024-01-01", periodLength: 5 })]);
    expect(status?.currentPhase).toBe("Menstrual");
  });

  it("identifies Follicular phase the day after the period ends", () => {
    setToday("2024-01-06");
    const status = calculateCycleStatus([
      entry({ periodStart: "2024-01-01", periodLength: 5, cycleLength: 28 }),
    ]);
    expect(status?.currentPhase).toBe("Follicular");
  });

  it("identifies Luteal phase in the second half of the cycle", () => {
    // With a 28-day cycle, luteal starts around day 14 (50% of 28)
    setToday("2024-01-18"); // day 18 — should be Luteal
    const status = calculateCycleStatus([
      entry({ periodStart: "2024-01-01", periodLength: 5, cycleLength: 28 }),
    ]);
    expect(status?.currentPhase).toBe("Luteal");
  });

  // ── phase structure ─────────────────────────────────────────────────────

  it("returns all four phases in the phases array", () => {
    setToday("2024-01-10");
    const status = calculateCycleStatus([
      entry({ periodStart: "2024-01-01", periodLength: 5, cycleLength: 28 }),
    ]);
    const names = status?.phases.map((p) => p.name);
    expect(names).toContain("Menstrual");
    expect(names).toContain("Follicular");
    expect(names).toContain("Ovulation");
    expect(names).toContain("Luteal");
  });

  it("Menstrual phase starts at day 1 and ends at periodLength", () => {
    setToday("2024-01-10");
    const status = calculateCycleStatus([
      entry({ periodStart: "2024-01-01", periodLength: 5, cycleLength: 28 }),
    ]);
    const menstrual = status?.phases.find((p) => p.name === "Menstrual");
    expect(menstrual?.startDay).toBe(1);
    expect(menstrual?.endDay).toBe(5);
  });

  // ── cycle & period length defaults ─────────────────────────────────────

  it("defaults to a 34-day cycle when no completed cycles exist", () => {
    setToday("2024-01-15");
    const status = calculateCycleStatus([
      entry({ periodStart: "2024-01-01", periodLength: 5, cycleLength: 0 }),
    ]);
    expect(status?.cycleLength).toBe(34);
  });

  it("defaults to a 4-day period length when periodLength is 0", () => {
    setToday("2024-01-15");
    const status = calculateCycleStatus([
      entry({ periodStart: "2024-01-01", periodLength: 0, cycleLength: 28 }),
    ]);
    expect(status?.periodLength).toBe(4);
  });

  it("uses the current entry's period length when it is set", () => {
    setToday("2024-01-10");
    const status = calculateCycleStatus([
      entry({ periodStart: "2024-01-01", periodLength: 7, cycleLength: 28 }),
    ]);
    expect(status?.periodLength).toBe(7);
  });

  // ── weighted average across multiple cycles ─────────────────────────────

  it("computes a weighted average cycle length from historical entries", () => {
    setToday("2024-04-15");
    const entries: CycleEntry[] = [
      entry({ id: "e1", periodStart: "2024-04-01", periodLength: 5, cycleLength: 0 }),
      entry({ id: "e2", periodStart: "2024-03-01", cycleNumber: 2, periodLength: 5, cycleLength: 28 }),
      entry({ id: "e3", periodStart: "2024-02-01", cycleNumber: 3, periodLength: 5, cycleLength: 32 }),
    ];
    const status = calculateCycleStatus(entries);
    expect(status?.cycleLength).toBeGreaterThanOrEqual(27);
    expect(status?.cycleLength).toBeLessThanOrEqual(33);
  });

  // ── nextPeriodDate prediction ───────────────────────────────────────────

  it("predicts the next period date as periodStart + avgCycleLength days", () => {
    setToday("2024-01-15");
    const status = calculateCycleStatus([
      entry({ periodStart: "2024-01-01", periodLength: 5, cycleLength: 28 }),
    ]);
    // 2024-01-01 + 28 days = 2024-01-29
    expect(status?.nextPeriodDate).toBe("2024-01-29");
  });

  it("returns daysUntilPeriod as a positive number when period is in the future", () => {
    setToday("2024-01-15");
    const status = calculateCycleStatus([
      entry({ periodStart: "2024-01-01", periodLength: 5, cycleLength: 28 }),
    ]);
    expect(status!.daysUntilPeriod).toBeGreaterThan(0);
  });

  // ── recentCycles ───────────────────────────────────────────────────────

  it("returns at most 3 recent completed cycles in recentCycles", () => {
    setToday("2024-05-01");
    const entries: CycleEntry[] = [
      entry({ id: "e1", periodStart: "2024-04-01", cycleLength: 0 }),
      entry({ id: "e2", periodStart: "2024-03-01", cycleNumber: 2, cycleLength: 28 }),
      entry({ id: "e3", periodStart: "2024-02-01", cycleNumber: 3, cycleLength: 29 }),
      entry({ id: "e4", periodStart: "2024-01-01", cycleNumber: 4, cycleLength: 27 }),
      entry({ id: "e5", periodStart: "2023-12-01", cycleNumber: 5, cycleLength: 30 }),
    ];
    const status = calculateCycleStatus(entries);
    expect(status?.recentCycles.length).toBeLessThanOrEqual(3);
  });

  it("includes the periodStart, cycleLength, and periodLength in each recentCycle entry", () => {
    setToday("2024-03-01");
    const entries: CycleEntry[] = [
      entry({ id: "e1", periodStart: "2024-02-01", cycleLength: 0, periodLength: 5 }),
      entry({ id: "e2", periodStart: "2024-01-01", cycleNumber: 2, cycleLength: 28, periodLength: 5 }),
    ];
    const status = calculateCycleStatus(entries);
    const recent = status?.recentCycles[0];
    expect(recent).toHaveProperty("start");
    expect(recent).toHaveProperty("length");
    expect(recent).toHaveProperty("periodLength");
  });
});

// ── getPhaseTips ─────────────────────────────────────────────────────────────

describe("getPhaseTips", () => {
  const phases: CyclePhase[] = ["Menstrual", "Follicular", "Ovulation", "Luteal"];

  it.each(phases)("returns non-empty tips for the %s phase", (phase) => {
    const tips = getPhaseTips(phase);
    expect(tips.nutrition).toBeTruthy();
    expect(tips.fitness).toBeTruthy();
    expect(tips.wellness).toBeTruthy();
  });

  it("mentions iron-rich foods for the Menstrual phase", () => {
    expect(getPhaseTips("Menstrual").nutrition.toLowerCase()).toContain("iron");
  });

  it("suggests high-intensity workouts for the Ovulation phase", () => {
    expect(getPhaseTips("Ovulation").fitness.toLowerCase()).toContain("high");
  });

  it("mentions magnesium for the Luteal phase", () => {
    expect(getPhaseTips("Luteal").nutrition.toLowerCase()).toContain("magnesium");
  });

  it("encourages new projects in the Follicular phase", () => {
    expect(getPhaseTips("Follicular").wellness.toLowerCase()).toMatch(/new|project|brainstorm/);
  });

  it("suggests rest for the Menstrual phase", () => {
    expect(getPhaseTips("Menstrual").wellness.toLowerCase()).toContain("rest");
  });
});

// ── typicalPeriodLength ──────────────────────────────────────────────────────

describe("typicalPeriodLength", () => {
  /** Entries whose only meaningful field is periodLength. */
  function withLengths(lengths: number[]): CycleEntry[] {
    return lengths.map((periodLength, i) => entry({ id: `e${i}`, periodLength }));
  }

  it("returns the median for an odd count of valid lengths", () => {
    expect(typicalPeriodLength(withLengths([4, 6, 5]))).toBe(5);
  });

  it("returns the LOWER median for an even count", () => {
    // sorted [4,5,6,7] → middle pair (5,6) → lower = 5
    expect(typicalPeriodLength(withLengths([7, 4, 6, 5]))).toBe(5);
  });

  it("falls back to 5 for an empty entries array", () => {
    expect(typicalPeriodLength([])).toBe(5);
  });

  it("falls back to 5 when no length is in the valid [1,14] band", () => {
    // 0 = unset/open entries, 46 = corrupted-era absurdity
    expect(typicalPeriodLength(withLengths([0, 0, 46]))).toBe(5);
  });

  it("excludes 0 and >14 values from the median instead of skewing it", () => {
    // Only 9 is in [1,14] → 9. A median that failed to exclude would sort
    // [0,0,9,20], take the lower middle 0, and clamp to 2 — unambiguous pin.
    expect(typicalPeriodLength(withLengths([0, 0, 20, 9]))).toBe(9);
  });

  it("clamps a degenerate low median up to 2", () => {
    expect(typicalPeriodLength(withLengths([1, 1, 1]))).toBe(2);
  });

  it("clamps a high median down to 10", () => {
    expect(typicalPeriodLength(withLengths([12, 13, 14]))).toBe(10);
  });
});
