import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

// The route resolves data access through the storage adapter, which (in
// self-host/test mode) is the Notion adapter — and that adapter reads *every*
// lib/notion export at construction time. So the mock must expose all of them,
// not just the three the route calls, or vitest's "no export defined" guard
// throws while the adapter object is being built. Only the create* functions
// are asserted on; the rest are inert stubs.
vi.mock("@/lib/notion", () => ({
  createDailyLog: vi.fn(),
  createMealLogItem: vi.fn(),
  createFoodItem: vi.fn(),
  getFoodLibrary: vi.fn(),
  getTodayNutrition: vi.fn(),
  getNutritionRange: vi.fn(),
  getHealthProfile: vi.fn(),
}));

import { POST } from "@/app/api/nutrition/log/route";
import { createDailyLog, createMealLogItem, createFoodItem } from "@/lib/notion";
import { emptyNutrients } from "@/lib/constants";
import type { LogMealRequest, NutrientValues } from "@/lib/types";

// ── Helpers ───────────────────────────────────────────────────────────────────

const APP = "https://app.example.com";

function logReq(body: Partial<LogMealRequest>): NextRequest {
  return new NextRequest(`${APP}/api/nutrition/log`, {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });
}

function item(overrides: Partial<LogMealRequest["items"][0]> = {}): LogMealRequest["items"][0] {
  return {
    name: "Idli",
    quantity: 2,
    portionDescription: "2 pieces",
    servingSize: 60,
    nutrients: { ...emptyNutrients(), calories: 150, protein: 4 } as NutrientValues,
    ...overrides,
  };
}

const validBody: LogMealRequest = {
  date: "2024-01-15",
  mealType: "Breakfast",
  inputMethod: "Manual",
  items: [item()],
};

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("POST /api/nutrition/log", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(createDailyLog).mockResolvedValue("log-id-123");
    vi.mocked(createMealLogItem).mockResolvedValue("item-id-456");
    vi.mocked(createFoodItem).mockResolvedValue("food-id-789");
  });

  // ── Input validation ───────────────────────────────────────────────────────

  it("returns 400 when date is missing", async () => {
    const res = await POST(logReq({ ...validBody, date: undefined as any }));
    expect(res.status).toBe(400);
  });

  it("returns 400 when mealType is missing", async () => {
    const res = await POST(logReq({ ...validBody, mealType: undefined as any }));
    expect(res.status).toBe(400);
  });

  it("returns 400 when items is empty", async () => {
    const res = await POST(logReq({ ...validBody, items: [] }));
    expect(res.status).toBe(400);
  });

  it("returns 400 when items is missing", async () => {
    const res = await POST(logReq({ ...validBody, items: undefined as any }));
    expect(res.status).toBe(400);
  });

  it("includes a descriptive error message in the 400 response", async () => {
    const body = await (await POST(logReq({ ...validBody, date: undefined as any }))).json();
    expect(body.error).toBeTruthy();
  });

  // ── Happy path ─────────────────────────────────────────────────────────────

  it("returns HTTP 200 for a valid request", async () => {
    const res = await POST(logReq(validBody));
    expect(res.status).toBe(200);
  });

  it("returns logId, itemIds, and totalNutrients", async () => {
    const body = await (await POST(logReq(validBody))).json();
    expect(body).toHaveProperty("logId");
    expect(body).toHaveProperty("itemIds");
    expect(body).toHaveProperty("totalNutrients");
  });

  it("logId matches the id returned by createDailyLog", async () => {
    const body = await (await POST(logReq(validBody))).json();
    expect(body.logId).toBe("log-id-123");
  });

  it("itemIds contains one entry per item", async () => {
    const body = await (await POST(logReq(validBody))).json();
    expect(body.itemIds).toHaveLength(1);
    expect(body.itemIds[0]).toBe("item-id-456");
  });

  // ── Nutrient aggregation ───────────────────────────────────────────────────

  it("totalNutrients is the sum of all item nutrients", async () => {
    const twoItems: LogMealRequest = {
      ...validBody,
      items: [
        item({ nutrients: { ...emptyNutrients(), calories: 150 } as NutrientValues }),
        item({ name: "Sambar", nutrients: { ...emptyNutrients(), calories: 80 } as NutrientValues }),
      ],
    };
    const body = await (await POST(logReq(twoItems))).json();
    expect(body.totalNutrients.calories).toBe(230);
  });

  // ── createDailyLog invocation ──────────────────────────────────────────────

  it("calls createDailyLog with the correct date and mealType", async () => {
    await POST(logReq(validBody));
    expect(vi.mocked(createDailyLog)).toHaveBeenCalledWith(
      expect.objectContaining({ date: "2024-01-15", mealType: "Breakfast" })
    );
  });

  it("sets the log name from food item names", async () => {
    await POST(logReq(validBody));
    expect(vi.mocked(createDailyLog)).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Idli" })
    );
  });

  it("creates one daily log per item, each named after its own item", async () => {
    await POST(
      logReq({
        ...validBody,
        items: [item({ name: "Idli" }), item({ name: "Sambar" })],
      })
    );
    // Each item is logged as its own daily-log entry — the long-standing
    // per-item design (see app/api/nutrition/log/route.ts; predates the
    // 5f46c66 parallelization). The route does NOT combine items into a
    // single comma-joined entry, so we expect one createDailyLog per item.
    expect(vi.mocked(createDailyLog)).toHaveBeenCalledTimes(2);
    expect(vi.mocked(createDailyLog)).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Idli" })
    );
    expect(vi.mocked(createDailyLog)).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Sambar" })
    );
  });

  // ── Save to library ────────────────────────────────────────────────────────

  it("does NOT call createFoodItem when saveToLibrary is false", async () => {
    await POST(logReq({ ...validBody, items: [item({ saveToLibrary: false })] }));
    expect(vi.mocked(createFoodItem)).not.toHaveBeenCalled();
  });

  it("calls createFoodItem when saveToLibrary is true and no foodItemId", async () => {
    await POST(logReq({ ...validBody, items: [item({ saveToLibrary: true })] }));
    expect(vi.mocked(createFoodItem)).toHaveBeenCalledTimes(1);
  });

  it("does NOT call createFoodItem when foodItemId is already provided", async () => {
    await POST(
      logReq({ ...validBody, items: [item({ foodItemId: "existing-id", saveToLibrary: true })] })
    );
    expect(vi.mocked(createFoodItem)).not.toHaveBeenCalled();
  });

  // ── Multiple items ─────────────────────────────────────────────────────────

  it("creates one MealLogItem per item in the request", async () => {
    await POST(
      logReq({
        ...validBody,
        items: [item({ name: "Idli" }), item({ name: "Dosa" }), item({ name: "Upma" })],
      })
    );
    expect(vi.mocked(createMealLogItem)).toHaveBeenCalledTimes(3);
  });

  // ── Error handling ─────────────────────────────────────────────────────────

  it("returns HTTP 500 when createDailyLog throws", async () => {
    vi.mocked(createDailyLog).mockRejectedValue(new Error("Notion error"));
    const res = await POST(logReq(validBody));
    expect(res.status).toBe(500);
  });

  it("returns HTTP 500 when createMealLogItem throws", async () => {
    vi.mocked(createMealLogItem).mockRejectedValue(new Error("DB write failed"));
    const res = await POST(logReq(validBody));
    expect(res.status).toBe(500);
    expect((await res.json())).toHaveProperty("error");
  });
});
