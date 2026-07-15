import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

// The label-scanning tests below exercise the REAL analyzeNutritionLabel (to
// assert on the actual prompt it sends) — only analyzeFood is stubbed out, so
// the underlying Anthropic SDK is mocked here to guarantee no live call ever
// happens and to let us inspect what was sent. vi.hoisted is required because
// vi.mock factories are hoisted above ordinary top-level const declarations.
const { anthropicCreateMock } = vi.hoisted(() => ({ anthropicCreateMock: vi.fn() }));
vi.mock("@anthropic-ai/sdk", () => ({
  default: class MockAnthropic {
    messages = { create: anthropicCreateMock };
  },
}));

vi.mock("@/lib/claude", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/claude")>();
  return { ...actual, analyzeFood: vi.fn() };
});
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
  getPushSubscriptions: vi.fn(),
  savePushSubscription: vi.fn(),
  deletePushSubscription: vi.fn(),
  markNudgesSent: vi.fn(),
}));

import { POST } from "@/app/api/nutrition/analyze/route";
// Label scanning rides the analyze-IMAGE route (the ＋ sheet's photo handler
// POSTs there); its label tests live in this file because the image route has
// no test file of its own yet.
import { POST as POST_IMAGE } from "@/app/api/nutrition/analyze-image/route";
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

function analyzeImageReq(body: object): NextRequest {
  return new NextRequest(`${APP}/api/nutrition/analyze-image`, {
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

  // ── kind is not a text-route concept ──────────────────────────────────────

  it("rejects a label-shaped body (no text) — the schema still requires text", async () => {
    // Pins the relocation: label scanning lives on the analyze-IMAGE route;
    // the text schema is passthrough (extra keys like `kind` are tolerated)
    // but `text` stays required, so a label payload cannot reach the model.
    const res = await POST(
      analyzeReq({ kind: "label", image: "base64labeldata", mimeType: "image/jpeg" })
    );
    expect(res.status).toBe(400);
    expect(vi.mocked(analyzeFood)).not.toHaveBeenCalled();
    expect(anthropicCreateMock).not.toHaveBeenCalled();
  });
});

// ── Label scanning (analyze-image route, kind: "label") ──────────────────────

describe("POST /api/nutrition/analyze-image — kind: \"label\"", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getFoodLibrary).mockResolvedValue([]);
  });

  it("reads a label photo via analyzeNutritionLabel, sends the label prompt, and tags the item as an estimate", async () => {
    anthropicCreateMock.mockResolvedValue({
      content: [
        {
          type: "text",
          text: JSON.stringify({
            items: [
              {
                name: "Peanut Butter",
                quantity: 1,
                portionDescription: "1 serving (30 g)",
                servingSize: 30,
                nutrients: { ...emptyNutrients(), calories: 180, protein: 7.5, sodium: 120 },
                confidence: "high",
              },
            ],
          }),
        },
      ],
    });

    const res = await POST_IMAGE(
      analyzeImageReq({ image: "base64labeldata", mimeType: "image/jpeg", kind: "label" })
    );
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.items).toHaveLength(1);
    expect(body.items[0].name).toBe("Peanut Butter");
    expect(body.items[0].servingSize).toBe(30);
    expect(body.items[0].nutrients.sodium).toBe(120);
    expect(body.items[0].source).toBe("estimate");
    expect(body.inputMethod).toBe("Image");

    // Labels carry their own numbers — no food-library fetch/matching.
    expect(vi.mocked(getFoodLibrary)).not.toHaveBeenCalled();

    // The LABEL prompt (not the meal/plate prompt) must be what was sent.
    const [request] = anthropicCreateMock.mock.calls[0] as [
      { messages: Array<{ content: Array<{ type: string; text?: string }> }> },
    ];
    const promptBlock = request.messages[0].content.find((c) => c.type === "text");
    expect(promptBlock?.text).toContain("nutrition facts panel");
  });

  it("400s a label request that has no image, without calling the model", async () => {
    const res = await POST_IMAGE(analyzeImageReq({ kind: "label", mimeType: "image/jpeg" }));
    expect(res.status).toBe(400);
    expect(anthropicCreateMock).not.toHaveBeenCalled();
  });

  it("zero-fills nutrient keys the model omitted — partial responses must not drop keys", async () => {
    // Haiku sometimes returns only the macros it could read off the panel.
    // Downstream scalers iterate Object.entries(nutrients), so an absent key
    // would silently vanish from every log/ring — the parse boundary must
    // guarantee the full 16-key shape.
    anthropicCreateMock.mockResolvedValue({
      content: [
        {
          type: "text",
          text: JSON.stringify({
            items: [
              {
                name: "Biscuits",
                quantity: 1,
                portionDescription: "2 biscuits (25 g)",
                servingSize: 25,
                // Only 8 of the 16 keys the prompt promises.
                nutrients: {
                  calories: 120, protein: 2, carbs: 18, fat: 4.5,
                  fiber: 0.5, sugar: 6, saturatedFat: 2, sodium: 90,
                },
                confidence: "medium",
              },
            ],
          }),
        },
      ],
    });

    const res = await POST_IMAGE(
      analyzeImageReq({ image: "base64labeldata", mimeType: "image/jpeg", kind: "label" })
    );
    expect(res.status).toBe(200);

    const body = await res.json();
    const nutrients = body.items[0].nutrients;
    // Every key of the canonical shape present…
    for (const key of Object.keys(emptyNutrients())) {
      expect(nutrients, `missing nutrient key "${key}"`).toHaveProperty(key);
    }
    // …the returned values survive, and the omitted ones are 0, not absent.
    expect(nutrients.calories).toBe(120);
    expect(nutrients.sodium).toBe(90);
    expect(nutrients.iron).toBe(0);
    expect(nutrients.b12).toBe(0);
    expect(nutrients.potassium).toBe(0);
    expect(Object.keys(nutrients).length).toBeGreaterThanOrEqual(16);
  });

  it("500s with the generic error body when the model call fails", async () => {
    anthropicCreateMock.mockRejectedValue(new Error("api down"));
    const res = await POST_IMAGE(
      analyzeImageReq({ image: "base64labeldata", mimeType: "image/jpeg", kind: "label" })
    );
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Failed to analyze food image" });
  });
});
