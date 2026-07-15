import { describe, it, expect, beforeEach, vi } from "vitest";
import { NextRequest } from "next/server";
import type { DailyNutritionLog } from "@/lib/types";
import { emptyNutrients } from "@/lib/constants";

const APP = "https://app.example.com";

// ── Storage mock (weight-route pattern: mutable store + mocked resolver,
// recording every getNutritionRange call's args) ────────────────────────────
const store = {
  meals: [] as DailyNutritionLog[],
  ranges: [] as Array<{ start: string; end: string }>,
};

vi.mock("@/lib/storage/request", () => ({
  getRequestStorage: vi.fn(async () => ({
    getNutritionRange: vi.fn(async (start: string, end: string) => {
      store.ranges.push({ start, end });
      return store.meals;
    }),
  })),
}));

import { GET } from "@/app/api/nutrition/recent-day/route";

function get(query: string) {
  return GET(new NextRequest(`${APP}/api/nutrition/recent-day${query}`));
}

function meal(overrides: Partial<DailyNutritionLog> = {}): DailyNutritionLog {
  return {
    id: "m1",
    date: "2026-07-10",
    mealType: "Breakfast",
    inputMethod: "Manual",
    nutrients: emptyNutrients(),
    ...overrides,
  };
}

beforeEach(() => {
  store.meals = [];
  store.ranges = [];
});

describe("GET /api/nutrition/recent-day", () => {
  it("meals on before-1 → that date + its meals only", async () => {
    store.meals = [
      meal({ id: "a", date: "2026-07-13", mealType: "Breakfast" }),
      meal({ id: "b", date: "2026-07-13", mealType: "Lunch" }),
      meal({ id: "c", date: "2026-07-10", mealType: "Dinner" }),
    ];
    const res = await get("?before=2026-07-14");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.date).toBe("2026-07-13");
    expect(body.meals).toHaveLength(2);
    expect(body.meals.map((m: DailyNutritionLog) => m.id).sort()).toEqual(["a", "b"]);
  });

  it("gap — meals only on before-3 (with older before-6 also present) → nearest wins", async () => {
    store.meals = [
      meal({ id: "old", date: "2026-07-08", mealType: "Dinner" }),
      meal({ id: "near", date: "2026-07-11", mealType: "Lunch" }),
    ];
    const res = await get("?before=2026-07-14");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.date).toBe("2026-07-11");
    expect(body.meals).toEqual([store.meals[1]]);
  });

  it("empty week → { date: null, meals: [] } 200", async () => {
    store.meals = [];
    const res = await get("?before=2026-07-14");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ date: null, meals: [] });
  });

  it("rejects a missing before param", async () => {
    const res = await get("");
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Invalid request");
    expect(store.ranges).toHaveLength(0);
  });

  it("rejects a malformed before param", async () => {
    const res = await get("?before=not-a-date");
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Invalid date");
    expect(store.ranges).toHaveLength(0);
  });

  it("rejects a rollover before param", async () => {
    const res = await get("?before=2026-02-30");
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Invalid date");
    expect(store.ranges).toHaveLength(0);
  });

  it("makes exactly ONE getNutritionRange call for (before-7, before-1)", async () => {
    await get("?before=2026-07-14");
    expect(store.ranges).toEqual([{ start: "2026-07-07", end: "2026-07-13" }]);
  });
});
