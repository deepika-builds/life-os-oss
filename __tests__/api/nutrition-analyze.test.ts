import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/claude", () => ({ analyzeFood: vi.fn() }));
// The route resolves getFoodLibrary through the storage adapter, which (in
// self-host/test mode) is the Notion adapter — and that adapter reads *every*
// lib/notion export at construction time. So the mock must expose all of them,
// not just the one the route calls, or vitest's "no export defined" guard
// throws while the adapter object is being built. Only getFoodLibrary is
// asserted on; the rest are inert stubs.
vi.mock("@/lib/notion", () => ({
  getFoodLibrary: vi.fn(),
  createFoodItem: vi.fn(),
  createDailyLog: vi.fn(),
  createMealLogItem: vi.fn(),
  getTodayNutrition: vi.fn(),
  getNutritionRange: vi.fn(),
  getHealthProfile: vi.fn(),
}));

import { POST } from "@/app/api/nutrition/analyze/route";
import { analyzeFood } from "@/lib/claude";
import { getFoodLibrary } from "@/lib/notion";
import { emptyNutrients } from "@/lib/constants";
import type { AnalyzedFood, FoodItem } from "@/lib/types";

// ── Helpers ───────────────────────────────────────────────────────────────────

const APP = "https://app.example.com";

function analyzeReq(body: object): NextRequest {
  return new NextRequest(`${APP}/api/nutrition/analyze`, {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });
}

function analyzedItem(overrides: Partial<AnalyzedFood> = {}): AnalyzedFood {
  return {
    name: "Idli",
    quantity: 2,
    portionDescription: "2 pieces",
    servingSize: 60,
    nutrients: { ...emptyNutrients(), calories: 150, protein: 4 },
    confidence: "high",
    ...overrides,
  };
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("POST /api/nutrition/analyze", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getFoodLibrary).mockResolvedValue([]);
    vi.mocked(analyzeFood).mockResolvedValue([]);
  });

  // ── Input validation ───────────────────────────────────────────────────────

  it("returns 400 when text is an empty string", async () => {
    const res = await POST(analyzeReq({ text: "", inputMethod: "Manual" }));
    expect(res.status).toBe(400);
    expect((await res.json())).toHaveProperty("error");
  });

  it("returns 400 when text is only whitespace", async () => {
    const res = await POST(analyzeReq({ text: "   ", inputMethod: "Manual" }));
    expect(res.status).toBe(400);
  });

  it("does NOT call analyzeFood when the input is invalid", async () => {
    await POST(analyzeReq({ text: "", inputMethod: "Manual" }));
    expect(vi.mocked(analyzeFood)).not.toHaveBeenCalled();
  });

  // ── Happy path ─────────────────────────────────────────────────────────────

  it("returns HTTP 200 for a valid food description", async () => {
    const res = await POST(analyzeReq({ text: "2 idli", inputMethod: "Voice" }));
    expect(res.status).toBe(200);
  });

  it("includes the parsed items in the response", async () => {
    vi.mocked(analyzeFood).mockResolvedValue([analyzedItem()]);
    const body = await (await POST(analyzeReq({ text: "2 idli", inputMethod: "Voice" }))).json();
    expect(body.items).toHaveLength(1);
    expect(body.items[0].name).toBe("Idli");
  });

  it("echoes rawInput in the response", async () => {
    const body = await (await POST(analyzeReq({ text: "dosa with chutney", inputMethod: "Manual" }))).json();
    expect(body.rawInput).toBe("dosa with chutney");
  });

  it("echoes inputMethod in the response", async () => {
    const body = await (await POST(analyzeReq({ text: "rice", inputMethod: "Voice" }))).json();
    expect(body.inputMethod).toBe("Voice");
  });

  it("defaults inputMethod to Manual when not provided", async () => {
    const body = await (await POST(analyzeReq({ text: "rice" }))).json(); // no inputMethod
    expect(body.inputMethod).toBe("Manual");
  });

  // ── Dependency wiring ──────────────────────────────────────────────────────

  it("passes the text and food library to analyzeFood", async () => {
    const mockLibrary = [{ id: "f1", name: "Rice" }] as FoodItem[];
    vi.mocked(getFoodLibrary).mockResolvedValue(mockLibrary);

    await POST(analyzeReq({ text: "rice", inputMethod: "Manual" }));

    expect(vi.mocked(analyzeFood)).toHaveBeenCalledWith("rice", mockLibrary);
  });

  it("fetches the food library on every request (not memoised here)", async () => {
    await POST(analyzeReq({ text: "samosa", inputMethod: "Manual" }));
    await POST(analyzeReq({ text: "chai", inputMethod: "Manual" }));
    expect(vi.mocked(getFoodLibrary)).toHaveBeenCalledTimes(2);
  });

  // ── Multiple items ─────────────────────────────────────────────────────────

  it("returns multiple analyzed items", async () => {
    vi.mocked(analyzeFood).mockResolvedValue([
      analyzedItem({ name: "Idli" }),
      analyzedItem({ name: "Sambar", portionDescription: "1 cup" }),
    ]);
    const body = await (await POST(analyzeReq({ text: "2 idli with sambar", inputMethod: "Manual" }))).json();
    expect(body.items).toHaveLength(2);
    expect(body.items.map((i: AnalyzedFood) => i.name)).toEqual(["Idli", "Sambar"]);
  });

  it("returns an empty items array when no food is recognised", async () => {
    vi.mocked(analyzeFood).mockResolvedValue([]);
    const body = await (await POST(analyzeReq({ text: "xyzzy", inputMethod: "Manual" }))).json();
    expect(body.items).toEqual([]);
  });

  // ── Error handling ─────────────────────────────────────────────────────────

  it("returns HTTP 500 when analyzeFood throws", async () => {
    vi.mocked(analyzeFood).mockRejectedValue(new Error("Claude API is down"));
    const res = await POST(analyzeReq({ text: "idli", inputMethod: "Manual" }));
    expect(res.status).toBe(500);
    expect((await res.json())).toHaveProperty("error");
  });

  it("returns HTTP 500 when getFoodLibrary throws", async () => {
    vi.mocked(getFoodLibrary).mockRejectedValue(new Error("Notion timeout"));
    const res = await POST(analyzeReq({ text: "dosa", inputMethod: "Manual" }));
    expect(res.status).toBe(500);
  });
});
