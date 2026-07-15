import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import type { AnalyzedFood } from "@/lib/types";
import { emptyNutrients } from "@/lib/constants";

const fetchMock = vi.fn<(code: string) => Promise<AnalyzedFood | null>>();
vi.mock("@/lib/off", () => ({
  fetchProductByBarcode: (code: string) => fetchMock(code),
}));

import { GET } from "@/app/api/nutrition/barcode/[code]/route";

function get(code: string) {
  return GET(
    new NextRequest(`https://app.example.com/api/nutrition/barcode/${code}`),
    { params: Promise.resolve({ code }) }
  );
}

const food: AnalyzedFood = {
  name: "Peanut Butter (Pintola)", quantity: 1, portionDescription: "30 g",
  servingSize: 30, nutrients: { ...emptyNutrients(), calories: 180 },
  confidence: "high", source: "barcode",
};

beforeEach(() => {
  // Explicit block body: an arrow with an implicit return handed vitest's
  // beforeEach a function value (mockReset() returns `this`), which Vitest
  // treats as an auto-registered teardown — it invoked fetchMock() again
  // after the test with no args, and once mockRejectedValue was set, that
  // failed the same test with a misleading stack location (pointing at
  // the mockRejectedValue line, not the teardown invocation).
  fetchMock.mockReset();
});

describe("GET /api/nutrition/barcode/[code]", () => {
  it("returns the mapped food for a known barcode", async () => {
    fetchMock.mockResolvedValue(food);
    const res = await get("8901234567890");
    expect(res.status).toBe(200);
    expect((await res.json()).item.name).toBe("Peanut Butter (Pintola)");
  });
  it("404s for an unknown product", async () => {
    fetchMock.mockResolvedValue(null);
    const res = await get("8901234567890");
    expect(res.status).toBe(404);
  });
  it("400s for a malformed code without calling OFF", async () => {
    const res = await get("not-a-barcode");
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("500s safely when the fetcher throws", async () => {
    fetchMock.mockRejectedValue(new Error("boom"));
    const res = await get("8901234567890");
    expect(res.status).toBe(500);
  });
  it("accepts an 8-digit EAN-8", async () => {
    fetchMock.mockResolvedValue(food);
    const res = await get("12345678");
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledWith("12345678");
  });
  it("accepts a 14-digit GTIN-14", async () => {
    fetchMock.mockResolvedValue(food);
    const res = await get("12345678901234");
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledWith("12345678901234");
  });
  it("rejects a 7-digit code without calling OFF", async () => {
    const res = await get("1234567");
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
