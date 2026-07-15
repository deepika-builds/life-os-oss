import { describe, it, expect } from "vitest";
import {
  symptomFrequency,
  cycleDayOf,
  timingPatterns,
  earliestSymptomLogDate,
} from "@/lib/symptom-patterns";

describe("symptomFrequency", () => {
  it("dedupes per cycle, excludes Mood:-prefixed entries, sorts by prevalence desc", () => {
    const entries = [
      { symptoms: ["Cramps", "Bloating", "Mood: Happy"] },
      { symptoms: ["Cramps"] },
      { symptoms: [] }, // empty cycle still counts in the denominator
      { symptoms: ["Cramps", "Cramps", "Bloating"] }, // dupe within one cycle
    ];

    expect(symptomFrequency(entries)).toEqual([
      { symptom: "Cramps", cycles: 3, totalCycles: 4 },
      { symptom: "Bloating", cycles: 2, totalCycles: 4 },
    ]);
  });

  it("breaks prevalence ties alphabetically", () => {
    const entries = [{ symptoms: ["Zeta"] }, { symptoms: ["Alpha"] }];
    expect(symptomFrequency(entries)).toEqual([
      { symptom: "Alpha", cycles: 1, totalCycles: 2 },
      { symptom: "Zeta", cycles: 1, totalCycles: 2 },
    ]);
  });

  it("returns [] for no entries", () => {
    expect(symptomFrequency([])).toEqual([]);
  });

  it("returns [] when every entry only logs Mood:-prefixed symptoms", () => {
    const entries = [{ symptoms: ["Mood: Happy"] }, { symptoms: ["Mood: Sad"] }];
    expect(symptomFrequency(entries)).toEqual([]);
  });
});

describe("cycleDayOf", () => {
  // Three cycles: 28-day, then 28-day, mirroring a typical history.
  const cycles = [
    { periodStart: "2026-01-01" },
    { periodStart: "2026-01-29" },
    { periodStart: "2026-02-26" },
  ];

  it("day 1 on periodStart itself", () => {
    expect(cycleDayOf("2026-01-01", cycles)).toEqual({ day: 1 });
    expect(cycleDayOf("2026-01-29", cycles)).toEqual({ day: 1 });
  });

  it("last day before the next cycle's start still belongs to the older cycle", () => {
    // 2026-01-28 is the day before cycle 2 starts (2026-01-29); diff from
    // cycle 1's 2026-01-01 is 27 days -> day 28.
    expect(cycleDayOf("2026-01-28", cycles)).toEqual({ day: 28 });
  });

  it("a gap date between two cycles still owns the older (still-current-at-that-point) cycle", () => {
    // 2026-01-03 falls between cycle 1's start (01-01) and cycle 2's start
    // (01-29) -> owned by cycle 1, day 3.
    expect(cycleDayOf("2026-01-03", cycles)).toEqual({ day: 3 });
  });

  it("returns null for a date preceding every cycle (pre-history)", () => {
    expect(cycleDayOf("2025-12-31", cycles)).toBeNull();
  });

  it("is unbounded for the newest cycle: a date 76 days past its start (no newer cycle to hand off to) still resolves, day 77", () => {
    // Deliberate per the design spec: no upper bound within the owning span
    // for the newest/current cycle. Day-of-year check: 2026-01-15 = doy 15,
    // 2026-04-01 = doy 90(Jan)+... = 31+28+31+1 = 91. Diff = 76 -> day 77.
    const twoOnly = [{ periodStart: "2026-01-01" }, { periodStart: "2026-01-15" }];
    expect(cycleDayOf("2026-04-01", twoOnly)).toEqual({ day: 77 });
  });

  it("does not require cycles to be pre-sorted (finds the true newest match)", () => {
    const shuffled = [
      { periodStart: "2026-02-26" },
      { periodStart: "2026-01-01" },
      { periodStart: "2026-01-29" },
    ];
    expect(cycleDayOf("2026-01-28", shuffled)).toEqual({ day: 28 });
  });
});

describe("timingPatterns", () => {
  // Single reference cycle so `date = periodStart + (day - 1)` is exact.
  const cycles = [{ periodStart: "2026-01-01" }];

  it("n=3 nearest-rank window spans the full min..max range (hand-computed: rank25=ceil(0.75)=1, rank75=ceil(2.25)=3)", () => {
    const occurrences = [
      { label: "Cramps", dates: ["2026-01-20", "2026-01-05", "2026-01-25"] }, // days 20, 5, 25
    ];
    expect(timingPatterns(occurrences, cycles)).toEqual([
      { label: "Cramps", dayLo: 5, dayHi: 25, count: 3 },
    ]);
  });

  it("n=4 nearest-rank excludes only the single largest value (hand-computed: rank25=ceil(1.0)=1, rank75=ceil(3.0)=3)", () => {
    const occurrences = [
      { label: "Bloating", dates: ["2026-01-30", "2026-01-05", "2026-01-20", "2026-01-10"] }, // days 30, 5, 20, 10
    ];
    expect(timingPatterns(occurrences, cycles)).toEqual([
      { label: "Bloating", dayLo: 5, dayHi: 20, count: 4 },
    ]);
  });

  it("n=6 nearest-rank excludes the single smallest and single largest (hand-computed: rank25=ceil(1.5)=2, rank75=ceil(4.5)=5)", () => {
    const occurrences = [
      {
        label: "Fatigue",
        // days 2, 8, 14, 20, 26, 32 (2026-02-01 = day 32: Jan has 31 days)
        dates: [
          "2026-01-02",
          "2026-01-26",
          "2026-01-14",
          "2026-02-01",
          "2026-01-08",
          "2026-01-20",
        ],
      },
    ];
    expect(timingPatterns(occurrences, cycles)).toEqual([
      { label: "Fatigue", dayLo: 8, dayHi: 26, count: 6 },
    ]);
  });

  it("drops labels below minCount entirely", () => {
    const occurrences = [
      { label: "RareSymptom", dates: ["2026-01-01", "2026-01-02"] }, // count 2 < default minCount 3
    ];
    expect(timingPatterns(occurrences, cycles)).toEqual([]);
  });

  it("drops null (pre-history) days before checking minCount, count reflects only resolved days", () => {
    const occurrences = [
      {
        label: "Headache",
        dates: ["2025-12-25", "2026-01-05", "2026-01-15", "2026-01-25"], // first resolves to null
      },
    ];
    // Remaining days: 5, 15, 25 -> n=3 -> dayLo=5, dayHi=25, count=3 (the
    // null date is dropped, not counted).
    expect(timingPatterns(occurrences, cycles)).toEqual([
      { label: "Headache", dayLo: 5, dayHi: 25, count: 3 },
    ]);
  });

  it("sorts results by count descending, ties broken alphabetically by label", () => {
    const occurrences = [
      { label: "Bloating", dates: ["2026-01-30", "2026-01-05", "2026-01-20", "2026-01-10"] }, // count 4
      {
        label: "Fatigue",
        dates: ["2026-01-02", "2026-01-26", "2026-01-14", "2026-02-01", "2026-01-08", "2026-01-20"],
      }, // count 6
      { label: "Zzz", dates: ["2026-01-01", "2026-01-02", "2026-01-03"] }, // count 3
      { label: "Cramps", dates: ["2026-01-20", "2026-01-05", "2026-01-25"] }, // count 3
      { label: "RareSymptom", dates: ["2026-01-01", "2026-01-02"] }, // count 2, dropped
    ];
    const result = timingPatterns(occurrences, cycles);
    expect(result.map((r) => r.label)).toEqual(["Fatigue", "Bloating", "Cramps", "Zzz"]);
  });

  it("honors a custom minCount", () => {
    const occurrences = [
      { label: "RareSymptom", dates: ["2026-01-01", "2026-01-11"] }, // count 2
    ];
    expect(timingPatterns(occurrences, cycles, 2)).toEqual([
      { label: "RareSymptom", dayLo: 1, dayHi: 11, count: 2 },
    ]);
  });

  it("maxDay drops over-cap days BEFORE the minCount gate: [5,8,77] capped at 70 leaves 2 < 3 → no pattern", () => {
    const occurrences = [
      // days 5, 8, 77 (2026-03-18 = day 77: 31 Jan + 28 Feb + 18 = 77)
      { label: "Cramps", dates: ["2026-01-05", "2026-01-08", "2026-03-18"] },
    ];
    expect(timingPatterns(occurrences, cycles, 3, 70)).toEqual([]);
  });

  it("maxDay excludes the outlier from the window AND the count: [5,8,12,77] capped at 70 → window over [5,8,12] only", () => {
    const occurrences = [
      // days 5, 8, 12, 77
      { label: "Cramps", dates: ["2026-01-05", "2026-01-08", "2026-01-12", "2026-03-18"] },
    ];
    // Surviving days [5,8,12], n=3: rank25=ceil(0.75)=1 → 5,
    // rank75=ceil(2.25)=3 → 12. Count reflects only in-cap days.
    expect(timingPatterns(occurrences, cycles, 3, 70)).toEqual([
      { label: "Cramps", dayLo: 5, dayHi: 12, count: 3 },
    ]);
  });

  it("keeps a day exactly at maxDay (inclusive cap)", () => {
    const occurrences = [
      // days 5, 8, 70 (2026-03-11 = day 70: 31 + 28 + 11)
      { label: "Cramps", dates: ["2026-01-05", "2026-01-08", "2026-03-11"] },
    ];
    expect(timingPatterns(occurrences, cycles, 3, 70)).toEqual([
      { label: "Cramps", dayLo: 5, dayHi: 70, count: 3 },
    ]);
  });

  it("applies no cap when maxDay is omitted (the day-77 outlier stays in)", () => {
    const occurrences = [
      { label: "Cramps", dates: ["2026-01-05", "2026-01-08", "2026-01-12", "2026-03-18"] },
    ];
    // All four days survive: [5,8,12,77], n=4: rank25=ceil(1.0)=1 → 5,
    // rank75=ceil(3.0)=3 → 12, count=4.
    expect(timingPatterns(occurrences, cycles)).toEqual([
      { label: "Cramps", dayLo: 5, dayHi: 12, count: 4 },
    ]);
  });
});

describe("earliestSymptomLogDate", () => {
  it("finds the minimum date across entries and symptoms", () => {
    // Annotated: TS otherwise infers a union of per-literal shapes whose
    // absent keys type as `undefined`, which fails Record's index signature.
    const entries: { symptomLog?: Record<string, string[]> }[] = [
      { symptomLog: { Cramps: ["2026-07-14", "2026-07-16"] } },
      { symptomLog: { Bloating: ["2026-06-20"], Headache: ["2026-06-25"] } },
      {}, // legacy entry without symptomLog
    ];
    expect(earliestSymptomLogDate(entries)).toBe("2026-06-20");
  });

  it("returns null when no entry has any dated symptom", () => {
    expect(earliestSymptomLogDate([])).toBeNull();
    expect(earliestSymptomLogDate([{}, { symptomLog: {} }])).toBeNull();
    expect(earliestSymptomLogDate([{ symptomLog: { Cramps: [] } }])).toBeNull();
  });
});
