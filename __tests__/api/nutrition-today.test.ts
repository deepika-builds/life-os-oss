import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

// ── Mocks must be hoisted above imports ─────────────────────────────────────
// The route resolves data access through the storage adapter, which (in
// self-host/test mode) is the Notion adapter — and that adapter reads *every*
// lib/notion export at construction time. So the mock must expose all of them,
// not just the two the route calls, or vitest's "no export defined" guard
// throws while the adapter object is being built. Only the functions exercised
// here are asserted on; the rest are inert stubs.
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

import { GET } from "@/app/api/nutrition/today/route";
import { getTodayNutrition, getHealthProfile } from "@/lib/notion";
import { emptyNutrients } from "@/lib/constants";
import type { DailyNutritionLog, HealthProfile } from "@/lib/types";

// ── Helpers ──────────────────────────────────────────────────────────────────

const APP = "https://app.example.com";

function todayReq(params = ""): NextRequest {
  return new NextRequest(`${APP}/api/nutrition/today${params ? `?${params}` : ""}`);
}

function meal(overrides: Partial<DailyNutritionLog> = {}): DailyNutritionLog {
  return {
    id: "m1",
    date: "2024-01-15",
    mealType: "Breakfast",
    inputMethod: "Manual",
    nutrients: emptyNutrients(),
    ...overrides,
  };
}

const fullProfile: HealthProfile = {
  id: "profile-1",
  weight: 60, height: 165, age: 28,
  bodyFatPercent: 20, muscleMass: 45, bmr: 1400, tdee: 1700,
  calorieTarget: 1600, proteinTarget: 120, satFatLimit: 15,
  stepGoal: 10_000, targetWeight: 55, targetBodyFatPercent: 18,
  expectedMeals: 3,
};

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("GET /api/nutrition/today", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getTodayNutrition).mockResolvedValue([]);
    vi.mocked(getHealthProfile).mockResolvedValue(null);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // ── HTTP basics ────────────────────────────────────────────────────────────

  it("returns HTTP 200 with the correct top-level shape", async () => {
    const res = await GET(todayReq());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toHaveProperty("date");
    expect(body).toHaveProperty("nutrients");
    expect(body).toHaveProperty("meals");
    expect(body).toHaveProperty("targets");
    expect(body).toHaveProperty("remaining");
  });

  // ── Date handling ──────────────────────────────────────────────────────────

  it("uses the date query param when provided", async () => {
    await GET(todayReq("date=2024-03-15"));
    expect(vi.mocked(getTodayNutrition)).toHaveBeenCalledWith("2024-03-15");
  });

  it("echoes the date back in the response", async () => {
    const res = await GET(todayReq("date=2024-03-15"));
    expect((await res.json()).date).toBe("2024-03-15");
  });

  it("defaults to today when no date param is supplied", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2024-06-10T12:00:00.000Z"));
    const res = await GET(todayReq());
    expect((await res.json()).date).toBe("2024-06-10");
  });

  // ── Nutrient aggregation ───────────────────────────────────────────────────

  it("sums nutrients across all meals of the day", async () => {
    vi.mocked(getTodayNutrition).mockResolvedValue([
      meal({ nutrients: { ...emptyNutrients(), calories: 400, protein: 30 } }),
      meal({ id: "m2", mealType: "Lunch", nutrients: { ...emptyNutrients(), calories: 600, protein: 40 } }),
    ]);
    const body = await (await GET(todayReq())).json();
    expect(body.nutrients.calories).toBe(1000);
    expect(body.nutrients.protein).toBe(70);
  });

  it("returns zero totals when no meals are logged", async () => {
    const body = await (await GET(todayReq())).json();
    expect(body.nutrients.calories).toBe(0);
  });

  // ── Target handling ────────────────────────────────────────────────────────

  it("uses hardcoded defaults when no health profile exists", async () => {
    const body = await (await GET(todayReq())).json();
    expect(body.targets.calories).toBe(1800);
    expect(body.targets.protein).toBe(90);
  });

  it("overrides calorie target from health profile", async () => {
    vi.mocked(getHealthProfile).mockResolvedValue(fullProfile);
    const body = await (await GET(todayReq())).json();
    expect(body.targets.calories).toBe(1600);
  });

  it("overrides protein target from health profile", async () => {
    vi.mocked(getHealthProfile).mockResolvedValue(fullProfile);
    const body = await (await GET(todayReq())).json();
    expect(body.targets.protein).toBe(120);
  });

  it("overrides saturated-fat limit from health profile", async () => {
    vi.mocked(getHealthProfile).mockResolvedValue(fullProfile);
    const body = await (await GET(todayReq())).json();
    expect(body.targets.saturatedFat).toBe(15);
  });

  it("falls back to default calorie target when profile.calorieTarget is 0", async () => {
    vi.mocked(getHealthProfile).mockResolvedValue({ ...fullProfile, calorieTarget: 0 });
    const body = await (await GET(todayReq())).json();
    expect(body.targets.calories).toBe(1800); // default
  });

  // ── Remaining calculation ──────────────────────────────────────────────────

  it("calculates remaining as target minus consumed", async () => {
    vi.mocked(getTodayNutrition).mockResolvedValue([
      meal({ nutrients: { ...emptyNutrients(), calories: 600 } }),
    ]);
    const body = await (await GET(todayReq())).json();
    expect(body.remaining.calories).toBe(1200); // 1800 - 600
  });

  it("remaining goes negative when consumed exceeds target", async () => {
    vi.mocked(getHealthProfile).mockResolvedValue({ ...fullProfile, calorieTarget: 1200 });
    vi.mocked(getTodayNutrition).mockResolvedValue([
      meal({ nutrients: { ...emptyNutrients(), calories: 1500 } }),
    ]);
    const body = await (await GET(todayReq())).json();
    expect(body.remaining.calories).toBe(-300);
  });

  // ── Error handling ─────────────────────────────────────────────────────────

  it("returns HTTP 500 when getTodayNutrition throws", async () => {
    vi.mocked(getTodayNutrition).mockRejectedValue(new Error("Notion is down"));
    const res = await GET(todayReq());
    expect(res.status).toBe(500);
    expect((await res.json())).toHaveProperty("error");
  });

  it("returns HTTP 500 when getHealthProfile throws", async () => {
    vi.mocked(getHealthProfile).mockRejectedValue(new Error("Auth error"));
    const res = await GET(todayReq());
    expect(res.status).toBe(500);
  });
});
