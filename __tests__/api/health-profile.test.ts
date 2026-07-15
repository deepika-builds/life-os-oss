import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

// The route resolves data access through the storage adapter, which (in
// self-host/test mode) is the Notion adapter — and that adapter reads *every*
// lib/notion export at construction time. So the mock must expose all of them,
// not just the one the route calls, or vitest's "no export defined" guard
// throws while the adapter object is being built. Only getHealthProfile is
// asserted on; the rest are inert stubs.
vi.mock("@/lib/notion", () => ({
  getHealthProfile: vi.fn(),
  getFoodLibrary: vi.fn(),
  createFoodItem: vi.fn(),
  createDailyLog: vi.fn(),
  createMealLogItem: vi.fn(),
  getTodayNutrition: vi.fn(),
  getNutritionRange: vi.fn(),
  getPushSubscriptions: vi.fn(),
  savePushSubscription: vi.fn(),
  deletePushSubscription: vi.fn(),
  markNudgesSent: vi.fn(),
}));

// The Notion adapter performs the health-profile update inline via its own
// `notion` client (`notion.pages.update()`) — and the adapter's cache
// invalidation runs through the same path. We mock the Notionhq client
// constructor so no real HTTP calls are made.
vi.mock("@notionhq/client", () => ({
  Client: vi.fn().mockImplementation(() => ({
    pages: { update: vi.fn().mockResolvedValue({}) },
  })),
}));

vi.mock("@/lib/cache", () => ({ cacheInvalidate: vi.fn() }));

import { GET, PATCH } from "@/app/api/health-profile/route";
import { getHealthProfile } from "@/lib/notion";
import type { HealthProfile } from "@/lib/types";

// ── Helpers ───────────────────────────────────────────────────────────────────

const APP = "https://app.example.com";
const URL = `${APP}/api/health-profile`;

const mockProfile: HealthProfile = {
  id: "page-abc",
  weight: 60, height: 165, age: 28,
  bodyFatPercent: 20, muscleMass: 45, bmr: 1400, tdee: 1700,
  calorieTarget: 1600, proteinTarget: 120, satFatLimit: 15,
  stepGoal: 10_000, targetWeight: 55, targetBodyFatPercent: 18,
  expectedMeals: 3,
};

// ── GET tests ─────────────────────────────────────────────────────────────────

describe("GET /api/health-profile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 200 and the profile when one exists", async () => {
    vi.mocked(getHealthProfile).mockResolvedValue(mockProfile);
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.id).toBe("page-abc");
    expect(body.calorieTarget).toBe(1600);
  });

  it("returns 404 when no profile is set up", async () => {
    vi.mocked(getHealthProfile).mockResolvedValue(null);
    const res = await GET();
    expect(res.status).toBe(404);
    expect((await res.json())).toHaveProperty("error");
  });

  it("returns 500 when getHealthProfile throws", async () => {
    vi.mocked(getHealthProfile).mockRejectedValue(new Error("Notion down"));
    const res = await GET();
    expect(res.status).toBe(500);
  });
});

// ── PATCH tests ───────────────────────────────────────────────────────────────

describe("PATCH /api/health-profile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getHealthProfile).mockResolvedValue(mockProfile);
  });

  function patchReq(body: object): NextRequest {
    return new NextRequest(URL, {
      method: "PATCH",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    });
  }

  it("returns 200 with { success: true } on a valid update", async () => {
    const res = await PATCH(patchReq({ weight: 58 }));
    expect(res.status).toBe(200);
    expect((await res.json()).success).toBe(true);
  });

  it("returns 404 when no profile exists to update", async () => {
    vi.mocked(getHealthProfile).mockResolvedValue(null);
    const res = await PATCH(patchReq({ weight: 58 }));
    expect(res.status).toBe(404);
  });

  it("returns 500 when getHealthProfile throws", async () => {
    vi.mocked(getHealthProfile).mockRejectedValue(new Error("DB error"));
    const res = await PATCH(patchReq({ weight: 58 }));
    expect(res.status).toBe(500);
  });

  it("accepts an empty body without erroring", async () => {
    const res = await PATCH(patchReq({}));
    expect(res.status).toBe(200);
  });

  it("ignores unknown fields in the request body", async () => {
    const res = await PATCH(patchReq({ unknownField: "foo", weight: 58 }));
    expect(res.status).toBe(200);
  });
});
