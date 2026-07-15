import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

// Mocks must be hoisted above imports — see __tests__/api/nutrition-today.test.ts
// for why the Notion adapter mock must expose every lib/notion export.
vi.mock("@/lib/notion", () => ({
  getTodayNutrition: vi.fn(),
  getHealthProfile: vi.fn(),
  getFoodLibrary: vi.fn(),
  createFoodItem: vi.fn(),
  createDailyLog: vi.fn(),
  createMealLogItem: vi.fn(),
  getNutritionRange: vi.fn(),
  getPushSubscriptions: vi.fn(),
  savePushSubscription: vi.fn(),
  deletePushSubscription: vi.fn(),
  markNudgesSent: vi.fn(),
}));

// C1 regression (final review, cross-tenant cache leak): the trends cache key
// must be scoped per-user in hosted mode, or one tenant's cached response
// leaks to another within the TTL. These two mocks let the hosted-mode tests
// below control "who is signed in" and "what does storage return" without a
// real Supabase client/session. `getRequestStorage` wraps the REAL
// implementation (via importOriginal) so the existing self-host tests above
// are unaffected — the self-host branch never touches Supabase, so this mock
// is inert for them; hosted tests override it with `mockResolvedValueOnce`
// per call.
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabase: vi.fn(),
}));
vi.mock("@/lib/storage/request", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/storage/request")>();
  return { ...actual, getRequestStorage: vi.fn(actual.getRequestStorage) };
});

import { GET } from "@/app/api/nutrition/trends/route";
import { getNutritionRange } from "@/lib/notion";
import { getRequestStorage } from "@/lib/storage/request";
import { createServerSupabase } from "@/lib/supabase/server";
import { emptyNutrients } from "@/lib/constants";
import { _setBackendForTests, cacheInvalidate } from "@/lib/cache";
import type { DailyNutritionLog } from "@/lib/types";

const APP = "https://app.example.com";

function trendsReq(params = ""): NextRequest {
  return new NextRequest(`${APP}/api/nutrition/trends${params ? `?${params}` : ""}`);
}

function meal(overrides: Partial<DailyNutritionLog> = {}): DailyNutritionLog {
  return {
    id: "m1",
    date: "2024-06-10",
    mealType: "Lunch",
    inputMethod: "Manual",
    nutrients: emptyNutrients(),
    ...overrides,
  };
}

describe("GET /api/nutrition/trends", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    _setBackendForTests(null);
    await cacheInvalidate("trends:");
    vi.mocked(getNutritionRange).mockResolvedValue([]);
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2024-06-10T12:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns HTTP 200 with the TrendsPayload shape", async () => {
    const res = await GET(trendsReq());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toHaveProperty("days");
    expect(body).toHaveProperty("avg");
    expect(body).toHaveProperty("topFoods");
    expect(body).toHaveProperty("loggedDays");
    expect(body).toHaveProperty("totalDays");
  });

  it("defaults to a 30-day window", async () => {
    const res = await GET(trendsReq());
    const body = await res.json();
    expect(body.totalDays).toBe(30);
  });

  it("honors ?days=7", async () => {
    const res = await GET(trendsReq("days=7"));
    const body = await res.json();
    expect(body.totalDays).toBe(7);
  });

  it("clamps days below 7 up to 7", async () => {
    const res = await GET(trendsReq("days=1"));
    const body = await res.json();
    expect(body.totalDays).toBe(7);
  });

  it("clamps days above 90 down to 90", async () => {
    const res = await GET(trendsReq("days=365"));
    const body = await res.json();
    expect(body.totalDays).toBe(90);
  });

  it("falls back to the default for a non-numeric days param", async () => {
    const res = await GET(trendsReq("days=abc"));
    const body = await res.json();
    expect(body.totalDays).toBe(30);
  });

  it("aggregates meals returned by storage.getNutritionRange", async () => {
    vi.mocked(getNutritionRange).mockResolvedValue([
      meal({ date: "2024-06-10", nutrients: { ...emptyNutrients(), calories: 500, protein: 25 } }),
    ]);
    const res = await GET(trendsReq("days=7"));
    const body = await res.json();
    expect(body.loggedDays).toBe(1);
    expect(body.avg).toEqual({ kcal: 500, protein: 25 });
  });

  it("serves a cached response without calling storage again on a repeat request", async () => {
    vi.mocked(getNutritionRange).mockResolvedValue([
      meal({ date: "2024-06-10", nutrients: { ...emptyNutrients(), calories: 400, protein: 20 } }),
    ]);
    await GET(trendsReq("days=7"));
    expect(getNutritionRange).toHaveBeenCalledTimes(1);

    await GET(trendsReq("days=7"));
    expect(getNutritionRange).toHaveBeenCalledTimes(1); // still 1 — served from cache
  });

  it("returns HTTP 500 when storage throws", async () => {
    vi.mocked(getNutritionRange).mockRejectedValue(new Error("Notion is down"));
    const res = await GET(trendsReq());
    expect(res.status).toBe(500);
    expect(await res.json()).toHaveProperty("error");
  });
});

// ── C1 regression: hosted (multi-tenant) mode must not cross-tenant-leak ────
//
// Before the fix, the cache key was `trends:<start>:<end>` with no user
// scoping — in hosted mode (shared Map on a warm lambda, or shared Upstash),
// user B's request within the 5-min TTL would be served user A's cached
// 30-day nutrition history. These tests set NEXT_PUBLIC_SUPABASE_URL so the
// route's resolveCacheScope() takes the hosted branch, and drive two
// different authenticated users through the same route module.
describe("GET /api/nutrition/trends (hosted / multi-tenant mode) — C1 regression", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    _setBackendForTests(null);
    await cacheInvalidate("trends:");
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2024-06-10T12:00:00.000Z"));
  });

  afterEach(() => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    vi.useRealTimers();
  });

  function mockSignedInAs(userId: string): void {
    vi.mocked(createServerSupabase).mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({ data: { user: { id: userId } }, error: null }),
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
  }

  function mockStorageReturns(meals: DailyNutritionLog[]): void {
    vi.mocked(getRequestStorage).mockResolvedValueOnce({
      getNutritionRange: vi.fn().mockResolvedValue(meals),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
  }

  it("does not serve user A's cached trends payload to user B", async () => {
    mockSignedInAs("user-a");
    mockStorageReturns([
      meal({ date: "2024-06-10", nutrients: { ...emptyNutrients(), calories: 100, protein: 5 } }),
    ]);
    const bodyA = await (await GET(trendsReq("days=7"))).json();
    expect(bodyA.avg.kcal).toBe(100);

    mockSignedInAs("user-b");
    mockStorageReturns([
      meal({ date: "2024-06-10", nutrients: { ...emptyNutrients(), calories: 200, protein: 10 } }),
    ]);
    const bodyB = await (await GET(trendsReq("days=7"))).json();

    // If the cache key were unscoped (the C1 bug), user B would get back
    // user A's cached kcal=100 payload instead of their own data.
    expect(bodyB.avg.kcal).toBe(200);
    // Both requests hit storage — proves the second request was NOT a
    // cross-tenant cache hit off user A's key.
    expect(getRequestStorage).toHaveBeenCalledTimes(2);
  });

  it("still caches per-user within a single hosted session (fix doesn't just disable caching)", async () => {
    mockSignedInAs("user-a");
    mockStorageReturns([
      meal({ date: "2024-06-10", nutrients: { ...emptyNutrients(), calories: 300, protein: 15 } }),
    ]);

    await GET(trendsReq("days=7"));
    expect(getRequestStorage).toHaveBeenCalledTimes(1);

    // Same user, repeat request — should be served from that user's cache
    // entry, not a second storage call.
    const res = await GET(trendsReq("days=7"));
    const body = await res.json();
    expect(body.avg.kcal).toBe(300);
    expect(getRequestStorage).toHaveBeenCalledTimes(1);
  });
});
