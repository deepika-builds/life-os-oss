import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import type { WeightEntry, HealthProfile } from "@/lib/types";
import { localDateString } from "@/lib/date";

const APP = "https://app.example.com";

// ── Storage mock (cycle-actions pattern: mutable store + mocked resolver) ───
const store = {
  entries: [] as WeightEntry[],
  profile: null as HealthProfile | null,
  configured: true,
  upsertThrowsNotConfigured: false,
  upserted: [] as Array<{ date: string; weightKg: number }>,
  profileUpdates: [] as Array<{ id: string; updates: Record<string, unknown> }>,
  ranges: [] as Array<{ start: string; end: string }>,
};

vi.mock("@/lib/storage/request", () => ({
  getRequestStorage: vi.fn(async () => ({
    getWeightEntries: vi.fn(async (start: string, end: string) => {
      store.ranges.push({ start, end });
      return store.entries;
    }),
    upsertWeightEntry: vi.fn(async (date: string, weightKg: number) => {
      if (store.upsertThrowsNotConfigured) {
        throw new Error(
          "Weight log is not configured: set NOTION_WEIGHT_LOG_DB (and create the matching Notion database) to enable weight history."
        );
      }
      store.upserted.push({ date, weightKg });
    }),
    isWeightLogConfigured: vi.fn(async () => store.configured),
    getHealthProfile: vi.fn(async () => store.profile),
    updateHealthProfile: vi.fn(async (id: string, updates: Record<string, unknown>) => {
      store.profileUpdates.push({ id, updates });
    }),
  })),
}));

import { GET, POST } from "@/app/api/weight/route";

function post(body: unknown) {
  return POST(
    new NextRequest(`${APP}/api/weight`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    })
  );
}

function get(query: string) {
  return GET(new NextRequest(`${APP}/api/weight${query}`));
}

/** ISO date n days before today (tests run TZ=UTC). */
function daysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return localDateString(d);
}

function daysAhead(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return localDateString(d);
}

function profile(overrides: Partial<HealthProfile> = {}): HealthProfile {
  return {
    id: "p1",
    weight: 60,
    height: 165,
    age: 30,
    bodyFatPercent: 0,
    muscleMass: 0,
    bmr: 0,
    tdee: 0,
    calorieTarget: 0,
    proteinTarget: 0,
    satFatLimit: 0,
    stepGoal: 0,
    targetWeight: 58,
    targetBodyFatPercent: 0,
    expectedMeals: 3,
    ...overrides,
  };
}

beforeEach(() => {
  store.entries = [];
  store.profile = profile();
  store.configured = true;
  store.upsertThrowsNotConfigured = false;
  store.upserted = [];
  store.profileUpdates = [];
  store.ranges = [];
});

describe("POST /api/weight", () => {
  it("upserts today's weight and syncs the profile", async () => {
    const res = await post({ weightKg: 65.2 });
    expect(res.status).toBe(200);
    expect(store.upserted[0]).toEqual({ date: localDateString(), weightKg: 65.2 });
    expect(store.profileUpdates[0]).toMatchObject({ id: "p1", updates: { weight: 65.2 } });
    expect(await res.json()).toEqual({ configured: true });
  });

  it("upserts a backdated entry without touching the profile", async () => {
    const date = daysAgo(3);
    const res = await post({ weightKg: 66, date });
    expect(res.status).toBe(200);
    expect(store.upserted[0]).toEqual({ date, weightKg: 66 });
    expect(store.profileUpdates).toHaveLength(0);
  });

  it("rejects a future date", async () => {
    const res = await post({ weightKg: 65, date: daysAhead(1) });
    expect(res.status).toBe(400);
    expect(store.upserted).toHaveLength(0);
  });

  it("rejects an impossible calendar date via the NaN guard, not the future check", async () => {
    const res = await post({ weightKg: 65, date: "2026-13-40" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Invalid date");
    expect(store.upserted).toHaveLength(0);
  });

  it("rejects weight below the sanity band", async () => {
    const res = await post({ weightKg: 12 });
    expect(res.status).toBe(400);
    expect(store.upserted).toHaveLength(0);
  });

  it("rejects weight above the sanity band", async () => {
    const res = await post({ weightKg: 480 });
    expect(res.status).toBe(400);
    expect(store.upserted).toHaveLength(0);
  });

  it("rejects a non-numeric weight", async () => {
    const res = await post({ weightKg: "abc" });
    expect(res.status).toBe(400);
    expect(store.upserted).toHaveLength(0);
  });

  it("reports configured:false when the store is unconfigured but still syncs today's profile", async () => {
    store.upsertThrowsNotConfigured = true;
    const res = await post({ weightKg: 65 });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ configured: false });
    expect(store.profileUpdates[0]).toMatchObject({ id: "p1", updates: { weight: 65 } });
  });
});

describe("GET /api/weight", () => {
  it("returns entries, configured, and targetWeightKg from the profile", async () => {
    store.entries = [
      { id: "w1", date: daysAgo(5), weightKg: 63 },
      { id: "w2", date: daysAgo(1), weightKg: 62.5 },
    ];
    store.profile = profile({ targetWeight: 58 });
    const res = await get(`?start=${daysAgo(7)}&end=${daysAgo(0)}`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      entries: store.entries,
      configured: true,
      targetWeightKg: 58,
    });
  });

  it("rejects a request missing start/end", async () => {
    const res = await get("");
    expect(res.status).toBe(400);
  });

  it("rejects malformed start/end", async () => {
    const res = await get("?start=not-a-date&end=2026-07-13");
    expect(res.status).toBe(400);
  });

  it("rejects an inverted range (end before start)", async () => {
    const res = await get(`?start=${daysAgo(1)}&end=${daysAgo(5)}`);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Invalid range");
    expect(store.ranges).toHaveLength(0);
  });

  it("clamps a >365-day span to the last 365 days before end", async () => {
    const end = daysAgo(0);
    const res = await get(`?start=${daysAgo(1800)}&end=${end}`);
    expect(res.status).toBe(200);
    // Start is clamped upward to end - 365 days; end is kept (recent data
    // is what matters).
    expect(store.ranges).toEqual([{ start: daysAgo(365), end }]);
  });
});
