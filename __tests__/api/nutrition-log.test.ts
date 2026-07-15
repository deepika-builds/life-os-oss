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
  createFoodItem: vi.fn(),
  getFoodLibrary: vi.fn(),
  getTodayNutrition: vi.fn(),
  getNutritionRange: vi.fn(),
  getHealthProfile: vi.fn(),
  getPushSubscriptions: vi.fn(),
  savePushSubscription: vi.fn(),
  deletePushSubscription: vi.fn(),
  markNudgesSent: vi.fn(),
}));

import { POST } from "@/app/api/nutrition/log/route";
import { createDailyLog, createFoodItem, getFoodLibrary } from "@/lib/notion";
import { emptyNutrients } from "@/lib/constants";
import type { LogMealRequest, NutrientValues, FoodItem } from "@/lib/types";

function libraryItem(overrides: Partial<FoodItem> = {}): FoodItem {
  return {
    id: "lib-1",
    name: "Dal",
    category: "Lunch",
    cuisine: "North Indian",
    servingSize: 200,
    customPortion: "1 katori",
    nutrients: emptyNutrients(),
    frequency: "Regular",
    source: "Home-cooked",
    ...overrides,
  };
}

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
    vi.mocked(createFoodItem).mockResolvedValue("food-id-789");
    vi.mocked(getFoodLibrary).mockResolvedValue([]);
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

  it("returns logId, logIds, and totalNutrients", async () => {
    const body = await (await POST(logReq(validBody))).json();
    expect(body).toHaveProperty("logId");
    expect(body).toHaveProperty("logIds");
    expect(body).toHaveProperty("totalNutrients");
    expect(body).not.toHaveProperty("itemIds");
  });

  it("logId matches the id returned by createDailyLog", async () => {
    const body = await (await POST(logReq(validBody))).json();
    expect(body.logId).toBe("log-id-123");
  });

  it("logIds contains one entry per item", async () => {
    const body = await (await POST(logReq(validBody))).json();
    expect(body.logIds).toHaveLength(1);
    expect(body.logIds[0]).toBe("log-id-123");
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

  // ── Dedupe against the existing library ───────────────────────────────────

  it("reuses an existing library match instead of creating a duplicate", async () => {
    vi.mocked(getFoodLibrary).mockResolvedValue([
      libraryItem({ id: "existing-dal", name: "Dal (1 katori)" }),
    ]);
    const body = await (
      await POST(logReq({ ...validBody, items: [item({ name: "Dal", saveToLibrary: true })] }))
    ).json();
    expect(vi.mocked(createFoodItem)).not.toHaveBeenCalled();
    expect(body.logIds).toHaveLength(1);
  });

  it("still creates when no library match is found", async () => {
    vi.mocked(getFoodLibrary).mockResolvedValue([libraryItem({ id: "unrelated", name: "Idli" })]);
    await POST(logReq({ ...validBody, items: [item({ name: "Dal", saveToLibrary: true })] }));
    expect(vi.mocked(createFoodItem)).toHaveBeenCalledTimes(1);
  });

  it("fetches the library exactly once per request regardless of item count", async () => {
    await POST(
      logReq({
        ...validBody,
        items: [
          item({ name: "Dal", saveToLibrary: true }),
          item({ name: "Rice", saveToLibrary: true }),
        ],
      })
    );
    expect(vi.mocked(getFoodLibrary)).toHaveBeenCalledTimes(1);
  });

  it("intra-request duplicate: two items with the same new name create only one library row", async () => {
    // Neither item's name is in the (stale) fetched library, so both would
    // naively create their own row without the claimed-name dedupe.
    await POST(
      logReq({
        ...validBody,
        items: [
          item({ name: "Dal", saveToLibrary: true }),
          item({ name: "dal", saveToLibrary: true }), // same normalized name
        ],
      })
    );
    expect(vi.mocked(createFoodItem)).toHaveBeenCalledTimes(1);
  });

  it("intra-request duplicates with different names each create their own row", async () => {
    await POST(
      logReq({
        ...validBody,
        items: [
          item({ name: "Dal", saveToLibrary: true }),
          item({ name: "Rice", saveToLibrary: true }),
        ],
      })
    );
    expect(vi.mocked(createFoodItem)).toHaveBeenCalledTimes(2);
  });

  // ── Error handling ─────────────────────────────────────────────────────────

  it("returns HTTP 500 when createDailyLog throws", async () => {
    vi.mocked(createDailyLog).mockRejectedValue(new Error("Notion error"));
    const res = await POST(logReq(validBody));
    expect(res.status).toBe(500);
  });
});
