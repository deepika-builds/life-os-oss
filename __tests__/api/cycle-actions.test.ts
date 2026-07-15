import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import type { CycleEntry } from "@/lib/cycle";
import { localDateString } from "@/lib/date";

// ── Storage mock (day-summary pattern: mock the request resolver) ────────────
const store = {
  entries: [] as CycleEntry[],
  created: [] as Array<Omit<CycleEntry, "id">>,
  updated: [] as Array<{ id: string } & Record<string, unknown>>,
};

vi.mock("@/lib/storage/request", () => ({
  getRequestStorage: vi.fn(async () => ({
    // Respects the limit arg (house convention: mocks respect args) — a
    // regression in the route's fetch window changes what this returns.
    getCycleEntries: vi.fn(async (limit = 10) => store.entries.slice(0, limit)),
    createCycleEntry: vi.fn(async (e: Omit<CycleEntry, "id">) => {
      store.created.push(e);
      return "new-id";
    }),
    updateCycleEntry: vi.fn(async (id: string, u: Record<string, unknown>) => {
      store.updated.push({ id, ...u });
    }),
  })),
}));

import { GET, POST } from "@/app/api/cycle/route";

function post(body: unknown) {
  return POST(
    new NextRequest("https://app.example.com/api/cycle", {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    })
  );
}

/** ISO date n days before today (tests run TZ=UTC). */
function daysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return localDateString(d);
}

function entry(overrides: Partial<CycleEntry> = {}): CycleEntry {
  return {
    id: "c1",
    cycleNumber: 3,
    periodStart: daysAgo(30),
    periodEnd: daysAgo(26),
    periodLength: 5,
    cycleLength: 0,
    currentPhase: "Luteal",
    symptoms: [],
    notes: "",
    ...overrides,
  };
}

beforeEach(() => {
  store.entries = [];
  store.created = [];
  store.updated = [];
});

describe("POST /api/cycle period_started with a date", () => {
  it("creates the entry with the backdated start", async () => {
    store.entries = [entry()];
    const res = await post({ action: "period_started", date: daysAgo(2) });
    expect(res.status).toBe(200);
    expect(store.created[0].periodStart).toBe(daysAgo(2));
  });

  it("computes the previous cycle length from the backdated start", async () => {
    store.entries = [entry({ periodStart: daysAgo(30) })];
    await post({ action: "period_started", date: daysAgo(2) });
    expect(store.updated[0]).toMatchObject({ id: "c1", cycleLength: 28 });
  });

  it("rejects a future date", async () => {
    const future = (() => {
      const d = new Date();
      d.setDate(d.getDate() + 1);
      return localDateString(d);
    })();
    const res = await post({ action: "period_started", date: future });
    expect(res.status).toBe(400);
  });

  it("rejects a start on/before the previous cycle's start", async () => {
    store.entries = [entry({ periodStart: daysAgo(30) })];
    const res = await post({ action: "period_started", date: daysAgo(30) });
    expect(res.status).toBe(400);
    expect(store.created).toHaveLength(0);
  });

  it("rejects a start inside the previous period's bleed window", async () => {
    store.entries = [entry({ periodStart: daysAgo(30), periodEnd: daysAgo(26) })];
    const res = await post({ action: "period_started", date: daysAgo(28) });
    expect(res.status).toBe(400);
    expect(store.created).toHaveLength(0);
  });

  it("allows a start just after the previous period's bleed window", async () => {
    store.entries = [entry({ periodStart: daysAgo(30), periodEnd: daysAgo(26) })];
    const res = await post({ action: "period_started", date: daysAgo(25) });
    expect(res.status).toBe(200);
    expect(store.created[0].periodStart).toBe(daysAgo(25));
  });

  it("rejects an unparseable month (13) via the invalid-date guard", async () => {
    // Only proves the month>12 case; the rollover case is separate below.
    const res = await post({ action: "period_started", date: "2026-13-40" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Invalid date");
    expect(store.created).toHaveLength(0);
  });

  it("rejects a rollover date (2026-02-30) via the round-trip check", async () => {
    // Parses without NaN (V8 rolls it to Mar 2) — no prior entries, so
    // nothing but the round-trip guard can reject this.
    const res = await post({ action: "period_started", date: "2026-02-30" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Invalid date");
    expect(store.created).toHaveLength(0);
  });

  it("still defaults to today without a date", async () => {
    const res = await post({ action: "period_started" });
    expect(res.status).toBe(200);
    expect(store.created[0].periodStart).toBe(localDateString());
  });
});

describe("POST /api/cycle period_started auto-close of an open previous period", () => {
  const NOTE = "Period end estimated (auto-closed when the next period was logged).";

  it("closes an open prev with a median-estimated end, merged into the ONE cycleLength update", async () => {
    store.entries = [
      entry({ id: "prev", periodStart: daysAgo(20), periodEnd: null, periodLength: 0 }),
      entry({ id: "h1", periodLength: 6 }),
      entry({ id: "h2", periodLength: 6 }),
      entry({ id: "h3", periodLength: 6 }),
    ];
    const res = await post({ action: "period_started", date: daysAgo(2) });
    expect(res.status).toBe(200);
    // SINGLE write for prev — two sequential updates would tear on failure.
    expect(store.updated).toHaveLength(1);
    expect(store.updated[0]).toEqual({
      id: "prev",
      cycleLength: 18,
      periodEnd: daysAgo(15), // prevStart + typical(6) − 1
      periodLength: 6,
      notes: NOTE,
    });
  });

  it("feeds the FULL 12-entry window into the median, not just the old 2-entry fetch", async () => {
    // Discriminating fixture: h1=9, h2–h4=5. With the widened fetch (12) the
    // median over [9,5,5,5] is 5 (lower median); with the pre-guard limit of
    // 2 the window would be [prev, h1] → median 9. Pins the 2→12 widening —
    // the getCycleEntries mock slices to the limit arg, so hardcoding 2 back
    // in the route turns this red.
    store.entries = [
      entry({ id: "prev", periodStart: daysAgo(20), periodEnd: null, periodLength: 0 }),
      entry({ id: "h1", periodLength: 9 }),
      entry({ id: "h2", periodLength: 5 }),
      entry({ id: "h3", periodLength: 5 }),
      entry({ id: "h4", periodLength: 5 }),
    ];
    const res = await post({ action: "period_started", date: daysAgo(2) });
    expect(res.status).toBe(200);
    expect(store.updated[0]).toMatchObject({
      id: "prev",
      periodEnd: daysAgo(16), // prevStart + median(5) − 1, NOT daysAgo(12) from median 9
      periodLength: 5,
    });
  });

  it("caps the estimated end at the day before the new start on a short gap", async () => {
    // newStart = prevStart + 2 → end = prevStart + 1, a 2-day bleed.
    store.entries = [
      entry({ id: "prev", periodStart: daysAgo(4), periodEnd: null, periodLength: 0 }),
      entry({ id: "h1", periodLength: 6 }),
    ];
    const res = await post({ action: "period_started", date: daysAgo(2) });
    expect(res.status).toBe(200);
    expect(store.updated[0]).toMatchObject({
      id: "prev",
      periodEnd: daysAgo(3),
      periodLength: 2,
    });
  });

  it("appends the estimate note after existing notes with a newline separator", async () => {
    store.entries = [
      entry({ id: "prev", periodStart: daysAgo(20), periodEnd: null, periodLength: 0, notes: "spotting early" }),
    ];
    const res = await post({ action: "period_started", date: daysAgo(2) });
    expect(res.status).toBe(200);
    expect(store.updated[0].notes).toBe(`spotting early\n${NOTE}`);
  });

  it("writes the note bare (no leading separator) when prev has no notes", async () => {
    store.entries = [
      entry({ id: "prev", periodStart: daysAgo(20), periodEnd: null, periodLength: 0, notes: "" }),
    ];
    await post({ action: "period_started", date: daysAgo(2) });
    expect(store.updated[0].notes).toBe(NOTE);
  });

  it("leaves a closed prev exactly as before — cycleLength only, no periodEnd write", async () => {
    store.entries = [entry({ periodStart: daysAgo(30), periodEnd: daysAgo(26) })];
    const res = await post({ action: "period_started", date: daysAgo(2) });
    expect(res.status).toBe(200);
    expect(store.updated).toHaveLength(1);
    expect(store.updated[0]).toEqual({ id: "c1", cycleLength: 28 });
    expect("periodEnd" in store.updated[0]).toBe(false);
  });
});

describe("POST /api/cycle period_ended with a date", () => {
  it("computes periodLength from the backdated end", async () => {
    store.entries = [entry({ periodStart: daysAgo(6), periodEnd: null })];
    const res = await post({ action: "period_ended", date: daysAgo(2) });
    expect(res.status).toBe(200);
    expect(store.updated[0]).toMatchObject({
      periodEnd: daysAgo(2),
      periodLength: 5, // inclusive: day-6 … day-2
    });
  });

  it("rejects an end before the period start", async () => {
    store.entries = [entry({ periodStart: daysAgo(3), periodEnd: null })];
    const res = await post({ action: "period_ended", date: daysAgo(5) });
    expect(res.status).toBe(400);
    expect(store.updated).toHaveLength(0);
  });

  it("rejects an unparseable month (13) via the invalid-date guard", async () => {
    // Only proves the month>12 case; the rollover case is separate below.
    store.entries = [entry({ periodStart: daysAgo(4), periodEnd: null })];
    const res = await post({ action: "period_ended", date: "2026-13-40" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Invalid date");
    expect(store.updated).toHaveLength(0);
  });

  it("rejects a rollover date (2026-02-30) via the round-trip check", async () => {
    // Parses without NaN (V8 rolls it to Mar 2). Assert the error BODY, not
    // just the status — a plain NaN guard lets this through to the
    // end-before-start compare, which 400s with a different message.
    store.entries = [entry({ periodStart: daysAgo(4), periodEnd: null })];
    const res = await post({ action: "period_ended", date: "2026-02-30" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Invalid date");
    expect(store.updated).toHaveLength(0);
  });

  it("defaults to today without a date", async () => {
    store.entries = [entry({ periodStart: daysAgo(4), periodEnd: null })];
    const res = await post({ action: "period_ended" });
    expect(res.status).toBe(200);
    expect(store.updated[0].periodEnd).toBe(localDateString());
  });

  it("allows a 14-day period exactly (cap boundary)", async () => {
    store.entries = [entry({ periodStart: daysAgo(13), periodEnd: null })];
    const res = await post({ action: "period_ended" });
    expect(res.status).toBe(200);
    expect(store.updated[0]).toMatchObject({ periodLength: 14 });
  });

  it("rejects a 15-day period with the HISTORY escape-hatch message", async () => {
    store.entries = [entry({ periodStart: daysAgo(14), periodEnd: null })];
    const res = await post({ action: "period_ended" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe(
      "That would be a 15-day period — if the dates are right, edit it from HISTORY"
    );
    expect(store.updated).toHaveLength(0);
  });
});

describe("POST /api/cycle log_daily symptomLog merge", () => {
  it("creates symptomLog entries with today's date when the entry has none yet", async () => {
    store.entries = [entry({ symptomLog: undefined })];
    const res = await post({ action: "log_daily", symptoms: ["Cramps", "Bloating"] });
    expect(res.status).toBe(200);
    expect(store.updated[0]).toMatchObject({
      id: "c1",
      symptoms: ["Cramps", "Bloating"],
      symptomLog: { Cramps: [localDateString()], Bloating: [localDateString()] },
    });
  });

  it("appends today to an existing symptom's dates and creates a new symptom's entry", async () => {
    const originalDates = [daysAgo(2)];
    store.entries = [entry({ symptomLog: { Cramps: originalDates } })];
    const res = await post({ action: "log_daily", symptoms: ["Cramps", "Bloating"] });
    expect(res.status).toBe(200);
    expect(store.updated[0].symptomLog).toEqual({
      Cramps: [daysAgo(2), localDateString()],
      Bloating: [localDateString()],
    });
    // Deep-copy regression pin: the merge must build fresh arrays — a future
    // shallow-copy refactor that pushes today onto the fetched entry's own
    // array in place must go red here.
    expect(originalDates).toEqual([daysAgo(2)]);
    expect(store.entries[0].symptomLog).toEqual({ Cramps: [daysAgo(2)] });
  });

  it("omits symptomLog from the update entirely when the merged map is empty", async () => {
    // Mood-only log on an entry with no dated history: writing `{}` would
    // diverge from the absent state it means, and would cost a legacy Notion
    // DB (no "Symptom Log" column) a throw-retry double round-trip on every
    // such log.
    store.entries = [entry({ symptomLog: undefined })];
    const res = await post({ action: "log_daily", mood: "calm" });
    expect(res.status).toBe(200);
    expect(store.updated[0].symptoms).toEqual(["Mood: calm"]);
    expect("symptomLog" in store.updated[0]).toBe(false);
  });

  it("does not duplicate today's date on a same-day re-log", async () => {
    store.entries = [
      entry({ symptomLog: { Cramps: [localDateString()] } }),
    ];
    const res = await post({ action: "log_daily", symptoms: ["Cramps"] });
    expect(res.status).toBe(200);
    expect(store.updated[0].symptomLog).toEqual({ Cramps: [localDateString()] });
  });

  it("never lets a Mood: -prefixed entry into the symptom log", async () => {
    store.entries = [entry({ symptomLog: undefined })];
    const res = await post({ action: "log_daily", mood: "energetic", symptoms: ["Cramps"] });
    expect(res.status).toBe(200);
    expect(store.updated[0].symptoms).toEqual(["Mood: energetic", "Cramps"]);
    expect(store.updated[0].symptomLog).toEqual({ Cramps: [localDateString()] });
    expect(Object.keys(store.updated[0].symptomLog as Record<string, string[]>)).not.toContain(
      "Mood: energetic"
    );
  });

  it("keeps the symptoms multi-select payload byte-identical to the pre-symptomLog shape", async () => {
    store.entries = [entry({ symptomLog: { Fatigue: [daysAgo(5)] } })];
    const res = await post({ action: "log_daily", mood: "calm", symptoms: ["Cramps", "Headache"] });
    expect(res.status).toBe(200);
    // Legacy shape: exactly the mood-prefixed + provided symptoms, in order,
    // nothing added/removed/reshaped by the new symptomLog merge.
    expect(store.updated[0].symptoms).toEqual(["Mood: calm", "Cramps", "Headache"]);
  });
});

describe("GET /api/cycle", () => {
  it("returns history with all fetched entries while entries stays capped at 3", async () => {
    // Five entries, newest first (mirrors getCycleEntries' real sort).
    store.entries = [
      entry({ id: "c5", periodStart: daysAgo(2), periodEnd: null, cycleLength: 0 }),
      entry({ id: "c4", periodStart: daysAgo(36), periodEnd: daysAgo(32) }),
      entry({ id: "c3", periodStart: daysAgo(68), periodEnd: daysAgo(64) }),
      entry({ id: "c2", periodStart: daysAgo(100), periodEnd: daysAgo(96) }),
      entry({ id: "c1", periodStart: daysAgo(132), periodEnd: daysAgo(128) }),
    ];
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.entries).toHaveLength(3);
    expect(body.entries.map((e: CycleEntry) => e.id)).toEqual(["c5", "c4", "c3"]);
    expect(body.history).toHaveLength(5);
    expect(body.history.map((e: CycleEntry) => e.id)).toEqual([
      "c5",
      "c4",
      "c3",
      "c2",
      "c1",
    ]);
  });
});
