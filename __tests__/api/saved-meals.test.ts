import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import type { SavedMeal, AnalyzedFood } from "@/lib/types";
import { emptyNutrients } from "@/lib/constants";

const APP = "https://app.example.com";

// ── Storage mock (weight.test.ts pattern: mutable store + mocked resolver) ──
const store = {
  combos: [] as SavedMeal[],
  configured: true,
  createThrowsNotConfigured: false,
  createThrowsGeneric: false,
  deleteThrowsNotConfigured: false,
  deleteThrowsGeneric: false,
  created: [] as Array<{ name: string; items: unknown[] }>,
  deleted: [] as string[],
};

const NOT_CONFIGURED_MESSAGE =
  "Saved meals are not configured: set NOTION_SAVED_MEALS_DB (and create the matching Notion database) to enable combos.";

vi.mock("@/lib/storage/request", () => ({
  getRequestStorage: vi.fn(async () => ({
    getSavedMeals: vi.fn(async () => store.combos),
    isSavedMealsConfigured: vi.fn(async () => store.configured),
    createSavedMeal: vi.fn(async (name: string, items: unknown[]) => {
      if (store.createThrowsNotConfigured) {
        throw new Error(NOT_CONFIGURED_MESSAGE);
      }
      if (store.createThrowsGeneric) {
        throw new Error("Notion API error: rate limited");
      }
      store.created.push({ name, items });
      return "new-id";
    }),
    deleteSavedMeal: vi.fn(async (id: string) => {
      if (store.deleteThrowsNotConfigured) {
        throw new Error(NOT_CONFIGURED_MESSAGE);
      }
      if (store.deleteThrowsGeneric) {
        throw new Error("Notion API error: not found");
      }
      store.deleted.push(id);
    }),
  })),
}));

import { GET, POST } from "@/app/api/saved-meals/route";
import { DELETE } from "@/app/api/saved-meals/[id]/route";

function get() {
  return GET();
}

function post(body: unknown) {
  return POST(
    new NextRequest(`${APP}/api/saved-meals`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    })
  );
}

function del(id: string) {
  return DELETE(new NextRequest(`${APP}/api/saved-meals/${id}`, { method: "DELETE" }), {
    params: Promise.resolve({ id }),
  });
}

function item(overrides: Record<string, unknown> = {}) {
  return {
    name: "Idli Sambar",
    quantity: 1,
    portionDescription: "",
    servingSize: 1,
    nutrients: { ...emptyNutrients(), calories: 220 },
    confidence: "high",
    ...overrides,
  };
}

function combo(overrides: Partial<SavedMeal> = {}): SavedMeal {
  return {
    id: "c1",
    name: "Usual breakfast",
    items: [item() as AnalyzedFood],
    ...overrides,
  };
}

beforeEach(() => {
  store.combos = [];
  store.configured = true;
  store.createThrowsNotConfigured = false;
  store.createThrowsGeneric = false;
  store.deleteThrowsNotConfigured = false;
  store.deleteThrowsGeneric = false;
  store.created = [];
  store.deleted = [];
});

describe("GET /api/saved-meals", () => {
  it("returns combos and configured passthrough from storage", async () => {
    store.combos = [combo(), combo({ id: "c2", name: "Post-run snack" })];
    store.configured = true;
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ combos: store.combos, configured: true });
  });

  it("reports configured:false with an empty list when the store isn't set up", async () => {
    store.combos = [];
    store.configured = false;
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ combos: [], configured: false });
  });
});

describe("POST /api/saved-meals", () => {
  it("creates a combo with the trimmed name and validated items", async () => {
    const res = await post({ name: "  Usual breakfast  ", items: [item(), item({ name: "Filter Coffee" })] });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ configured: true });
    expect(store.created).toHaveLength(1);
    expect(store.created[0].name).toBe("Usual breakfast");
    expect(store.created[0].items).toHaveLength(2);
  });

  it("rejects an empty name", async () => {
    const res = await post({ name: "", items: [item()] });
    expect(res.status).toBe(400);
    expect(store.created).toHaveLength(0);
  });

  it("rejects a whitespace-only name", async () => {
    const res = await post({ name: "   ", items: [item()] });
    expect(res.status).toBe(400);
    expect(store.created).toHaveLength(0);
  });

  it("rejects a name over 60 chars after trimming", async () => {
    const res = await post({ name: "  " + "a".repeat(61) + "  ", items: [item()] });
    expect(res.status).toBe(400);
    expect(store.created).toHaveLength(0);
  });

  it("accepts a name that is exactly 60 chars after trimming", async () => {
    const res = await post({ name: "  " + "a".repeat(60) + "  ", items: [item()] });
    expect(res.status).toBe(200);
    expect(store.created[0].name).toBe("a".repeat(60));
  });

  it("rejects an empty items array", async () => {
    const res = await post({ name: "Combo", items: [] });
    expect(res.status).toBe(400);
    expect(store.created).toHaveLength(0);
  });

  it("rejects more than 20 items", async () => {
    const items = Array.from({ length: 21 }, (_, i) => item({ name: `Item ${i}` }));
    const res = await post({ name: "Combo", items });
    expect(res.status).toBe(400);
    expect(store.created).toHaveLength(0);
  });

  it("accepts exactly 20 items", async () => {
    const items = Array.from({ length: 20 }, (_, i) => item({ name: `Item ${i}` }));
    const res = await post({ name: "Combo", items });
    expect(res.status).toBe(200);
    expect(store.created[0].items).toHaveLength(20);
  });

  it("rejects an item missing a name", async () => {
    const res = await post({ name: "Combo", items: [item({ name: undefined })] });
    expect(res.status).toBe(400);
    expect(store.created).toHaveLength(0);
  });

  it("rejects an item with a non-numeric calories value", async () => {
    const res = await post({
      name: "Combo",
      items: [item({ nutrients: { ...emptyNutrients(), calories: "220" } })],
    });
    expect(res.status).toBe(400);
    expect(store.created).toHaveLength(0);
  });

  it("rejects a malformed JSON body", async () => {
    const res = await POST(
      new NextRequest(`${APP}/api/saved-meals`, {
        method: "POST",
        body: "not json",
        headers: { "Content-Type": "application/json" },
      })
    );
    expect(res.status).toBe(400);
  });

  it("reports configured:false when the store is unconfigured, without erroring", async () => {
    store.createThrowsNotConfigured = true;
    const res = await post({ name: "Combo", items: [item()] });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ configured: false });
  });

  it("returns 500 via safeMessage on a generic storage error", async () => {
    store.createThrowsGeneric = true;
    const res = await post({ name: "Combo", items: [item()] });
    expect(res.status).toBe(500);
  });
});

describe("DELETE /api/saved-meals/[id]", () => {
  it("deletes the combo by id", async () => {
    const res = await del("c1");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ configured: true });
    expect(store.deleted).toEqual(["c1"]);
  });

  it("rejects a whitespace-only id without touching the store", async () => {
    const res = await del("  ");
    expect(res.status).toBe(400);
    expect(store.deleted).toHaveLength(0);
  });

  it("reports configured:false when the store is unconfigured, without erroring", async () => {
    store.deleteThrowsNotConfigured = true;
    const res = await del("c1");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ configured: false });
  });

  it("returns 500 on a generic storage error", async () => {
    store.deleteThrowsGeneric = true;
    const res = await del("c1");
    expect(res.status).toBe(500);
  });
});
