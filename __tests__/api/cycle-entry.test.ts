import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import type { CycleEntry } from "@/lib/cycle";
import { localDateString } from "@/lib/date";

// ── Storage mock (cycle-actions.test.ts pattern: mock the request resolver) ──
const store = {
  entries: [] as CycleEntry[],
  updated: [] as Array<{ id: string } & Record<string, unknown>>,
  deleted: [] as string[],
};

vi.mock("@/lib/storage/request", () => ({
  getRequestStorage: vi.fn(async () => ({
    // Honors `limit` like the real adapters do — the recompute-window size
    // (how many entries the route can see when locating neighbors) is itself
    // under test in the boundary-neighbor tests below.
    getCycleEntries: vi.fn(async (limit = 10) => store.entries.slice(0, limit)),
    updateCycleEntry: vi.fn(async (id: string, u: Record<string, unknown>) => {
      store.updated.push({ id, ...u });
    }),
    deleteCycleEntry: vi.fn(async (id: string) => {
      store.deleted.push(id);
    }),
  })),
}));

import { PATCH, DELETE } from "@/app/api/cycle/[id]/route";

// Route URL is fixed (a dummy path segment) — the handlers only read `id`
// from the resolved `params` promise below, mirroring how Next.js's router
// hands routes already-decoded params (so a whitespace id here is the plain
// string, not a "%20"-encoded one).
function patch(id: string, body: unknown) {
  return PATCH(
    new NextRequest("https://app.example.com/api/cycle/x", {
      method: "PATCH",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    }),
    { params: Promise.resolve({ id }) }
  );
}

function del(id: string) {
  return DELETE(
    new NextRequest("https://app.example.com/api/cycle/x", { method: "DELETE" }),
    { params: Promise.resolve({ id }) }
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
    cycleNumber: 1,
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

// Fixture: THREE entries newest-first.
//   C — current, open (start day-10, end null, cycleLength 0)
//   B — start day-40, end day-36, periodLength 5, cycleLength 30
//   A — start day-72, end day-67, periodLength 6, cycleLength 32
//
// Hand-checked independently of the plan (all matched the plan's numbers):
//   B.periodLength = day-40..day-36 inclusive = 5
//   B.cycleLength  = C.start(-10) - B.start(-40) = 30
//   A.periodLength = day-72..day-67 inclusive = 6
//   A.cycleLength  = B.start(-40) - A.start(-72) = 32
function baseFixture() {
  const C = entry({
    id: "C",
    cycleNumber: 3,
    periodStart: daysAgo(10),
    periodEnd: null,
    periodLength: 0,
    cycleLength: 0,
  });
  const B = entry({
    id: "B",
    cycleNumber: 2,
    periodStart: daysAgo(40),
    periodEnd: daysAgo(36),
    periodLength: 5,
    cycleLength: 30,
  });
  const A = entry({
    id: "A",
    cycleNumber: 1,
    periodStart: daysAgo(72),
    periodEnd: daysAgo(67),
    periodLength: 6,
    cycleLength: 32,
  });
  return [C, B, A];
}

beforeEach(() => {
  store.entries = baseFixture();
  store.updated = [];
  store.deleted = [];
});

describe("PATCH /api/cycle/[id] — recompute", () => {
  it("moves B's start earlier: recomputes B's periodLength+cycleLength and re-spans A", async () => {
    // New B.start = day-42, B.end unchanged = day-36.
    //   periodLength = day-42..day-36 inclusive = 7
    //   B.cycleLength = C.start(-10) - newB.start(-42) = 32
    //   A.cycleLength = newB.start(-42) - A.start(-72) = 30
    const res = await patch("B", { periodStart: daysAgo(42) });
    expect(res.status).toBe(200);
    expect(store.updated).toHaveLength(2);
    expect(store.updated[0]).toEqual({
      id: "B",
      periodStart: daysAgo(42),
      periodLength: 7,
      cycleLength: 32,
    });
    expect(store.updated[1]).toEqual({ id: "A", cycleLength: 30 });
  });

  it("moves B's end only: recomputes periodLength, leaves cycleLength and A untouched", async () => {
    // B.start unchanged = day-40, new B.end = day-35.
    //   periodLength = day-40..day-35 inclusive = 6
    const res = await patch("B", { periodEnd: daysAgo(35) });
    expect(res.status).toBe(200);
    expect(store.updated).toHaveLength(1);
    expect(store.updated[0]).toEqual({
      id: "B",
      periodEnd: daysAgo(35),
      periodLength: 6,
    });
  });

  it("moves C's (newest, open) start: C.cycleLength stays 0 (no newer), B re-spans", async () => {
    // New C.start = day-12, C.end stays null → periodLength 0.
    //   B.cycleLength = newC.start(-12) - B.start(-40) = 28
    const res = await patch("C", { periodStart: daysAgo(12) });
    expect(res.status).toBe(200);
    expect(store.updated).toHaveLength(2);
    expect(store.updated[0]).toEqual({
      id: "C",
      periodStart: daysAgo(12),
      periodLength: 0,
    });
    expect(store.updated[1]).toEqual({ id: "B", cycleLength: 28 });
  });
});

describe("PATCH /api/cycle/[id] — guards", () => {
  it("rejects B's start on the older boundary (A's periodEnd)", async () => {
    const res = await patch("B", { periodStart: daysAgo(67) }); // == A.periodEnd
    expect(res.status).toBe(400);
    expect(store.updated).toHaveLength(0);
  });

  it("rejects B's end on the newer boundary (C's periodStart)", async () => {
    const res = await patch("B", { periodEnd: daysAgo(10) }); // == C.periodStart
    expect(res.status).toBe(400);
    expect(store.updated).toHaveLength(0);
  });

  it("rejects end before start within the same entry", async () => {
    // start day-30 (more recent) with end day-36 (earlier) → end < start.
    const res = await patch("B", { periodStart: daysAgo(30), periodEnd: daysAgo(36) });
    expect(res.status).toBe(400);
    expect(store.updated).toHaveLength(0);
  });

  it("rejects a future date", async () => {
    const future = (() => {
      const d = new Date();
      d.setDate(d.getDate() + 1);
      return localDateString(d);
    })();
    const res = await patch("C", { periodStart: future });
    expect(res.status).toBe(400);
    expect(store.updated).toHaveLength(0);
  });

  it("rejects an unparseable month (13) with the calendar-validity error, not the future check", async () => {
    // Only proves the month>12 (NaN) case — day-rollover dates like
    // "2026-02-30" parse fine and are covered by the round-trip test below.
    const res = await patch("B", { periodStart: "2026-13-40" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Invalid date");
    expect(store.updated).toHaveLength(0);
  });

  it("rejects a rollover date (2026-02-30) via the round-trip check", async () => {
    // new Date("2026-02-30") is NOT NaN — V8 rolls it to Mar 2 — so a plain
    // NaN check would store the raw string while the math used the rolled
    // date. Target A (the oldest, no older neighbor) so no other guard can
    // mask this one: without the round-trip check this request succeeds.
    const res = await patch("A", { periodStart: "2026-02-30" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Invalid date");
    expect(store.updated).toHaveLength(0);
  });

  it("rejects an empty body (neither field present)", async () => {
    const res = await patch("B", {});
    expect(res.status).toBe(400);
    expect(store.updated).toHaveLength(0);
  });

  it("rejects a whitespace-only id", async () => {
    const res = await patch("  ", { periodStart: daysAgo(5) });
    expect(res.status).toBe(400);
    expect(store.updated).toHaveLength(0);
  });

  it("404s on an unknown id", async () => {
    const res = await patch("does-not-exist", { periodStart: daysAgo(5) });
    expect(res.status).toBe(404);
    expect(store.updated).toHaveLength(0);
  });
});

// The recompute window must be wider than GET's 24-display cap: a target at
// index 23 of a 24-entry window has a REAL older neighbor at index 24 that
// the route would never see — the overlap guard silently skips and DELETE
// never re-spans. Reachable at ~2 years of real cycles.
describe("recompute window sees past the 24-display cap", () => {
  // 25 entries newest-first: entries[i] starts 10+32i days ago, ends 6+32i
  // days ago (periodLength 5, cycleLength 32, newest open-ended at 0 is not
  // needed here — all closed keeps the math uniform).
  //   e24 = entries[23]: start day-746, end day-742
  //   e25 = entries[24]: start day-778, end day-774
  //   e23 = entries[22]: start day-714
  function manyFixture(count: number): CycleEntry[] {
    return Array.from({ length: count }, (_, i) =>
      entry({
        id: `e${i + 1}`,
        cycleNumber: count - i,
        periodStart: daysAgo(10 + 32 * i),
        periodEnd: daysAgo(6 + 32 * i),
        periodLength: 5,
        cycleLength: i === 0 ? 0 : 32,
      })
    );
  }

  beforeEach(() => {
    store.entries = manyFixture(25);
  });

  it("PATCH on the 24th entry still finds the 25th as older neighbor — overlap guard fires", async () => {
    // day-775 falls inside e25's bleed window (day-778..day-774): must 400.
    // With a 24-entry window e25 is invisible → older=null → the guard is
    // skipped and overlapping periods get written.
    const res = await patch("e24", { periodStart: daysAgo(775) });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("overlaps");
    expect(store.updated).toHaveLength(0);
  });

  it("DELETE on the 24th entry re-spans the 25th across the gap", async () => {
    // e25.cycleLength = e23.start(day-714) - e25.start(day-778) = 64.
    // With a 24-entry window e25 is invisible → no re-span → silent stale
    // cycleLength feeding the prediction average.
    const res = await del("e24");
    expect(res.status).toBe(200);
    expect(store.deleted).toEqual(["e24"]);
    expect(store.updated).toEqual([{ id: "e25", cycleLength: 64 }]);
  });
});

describe("DELETE /api/cycle/[id]", () => {
  it("deletes B (middle) and re-spans A across C", async () => {
    // A.cycleLength = C.start(-10) - A.start(-72) = 62
    const res = await del("B");
    expect(res.status).toBe(200);
    expect(store.deleted).toEqual(["B"]);
    expect(store.updated).toEqual([{ id: "A", cycleLength: 62 }]);
  });

  it("deletes C (newest): B's cycleLength resets to 0 (no newer remains)", async () => {
    const res = await del("C");
    expect(res.status).toBe(200);
    expect(store.deleted).toEqual(["C"]);
    expect(store.updated).toEqual([{ id: "B", cycleLength: 0 }]);
  });

  it("rejects a whitespace-only id", async () => {
    const res = await del("  ");
    expect(res.status).toBe(400);
    expect(store.deleted).toHaveLength(0);
  });

  it("404s on an unknown id", async () => {
    const res = await del("does-not-exist");
    expect(res.status).toBe(404);
    expect(store.deleted).toHaveLength(0);
  });
});
