import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { emptyNutrients } from "@/lib/constants";
import type {
  DailyNutritionLog,
  HealthProfile,
} from "@/lib/types";
import type { CycleEntry } from "@/lib/cycle";
import type { FitnessEntry } from "@/lib/fitness";
import type { WellnessEntry } from "@/lib/wellness";
import type { SkincareEntry } from "@/lib/skincare";

// ── Storage mock (per the foods-search pattern: mock the request resolver) ────
// A single mutable fixture object the tests reconfigure before each call.
const store = {
  meals: [] as DailyNutritionLog[],
  fitness: null as FitnessEntry | null,
  wellness: null as WellnessEntry | null,
  skincare: null as SkincareEntry | null,
  cycleEntries: [] as CycleEntry[],
  profile: null as HealthProfile | null,
};

vi.mock("@/lib/storage/request", () => ({
  getRequestStorage: vi.fn(async () => ({
    getTodayNutrition: vi.fn(async () => store.meals),
    getTodayFitness: vi.fn(async () => store.fitness),
    getWellnessEntry: vi.fn(async () => store.wellness),
    getSkincareEntry: vi.fn(async () => store.skincare),
    getCycleEntries: vi.fn(async () => store.cycleEntries),
    getHealthProfile: vi.fn(async () => store.profile),
  })),
}));

import { GET } from "@/app/api/day-summary/route";

// ── Helpers ──────────────────────────────────────────────────────────────────

const APP = "https://app.example.com";
function req(params = ""): NextRequest {
  return new NextRequest(`${APP}/api/day-summary${params ? `?${params}` : ""}`);
}

function meal(overrides: Partial<DailyNutritionLog> = {}): DailyNutritionLog {
  return {
    id: "m1",
    date: "2026-07-05",
    name: "Idli",
    mealType: "Breakfast",
    inputMethod: "Manual",
    nutrients: emptyNutrients(),
    ...overrides,
  };
}

const profile: HealthProfile = {
  id: "p1",
  weight: 60, height: 165, age: 28,
  bodyFatPercent: 20, muscleMass: 45, bmr: 1400, tdee: 1700,
  calorieTarget: 1800, proteinTarget: 100, satFatLimit: 15,
  stepGoal: 10_000, targetWeight: 55, targetBodyFatPercent: 18,
  expectedMeals: 3,
};

function resetStore() {
  store.meals = [];
  store.fitness = null;
  store.wellness = null;
  store.skincare = null;
  store.cycleEntries = [];
  store.profile = null;
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe("GET /api/day-summary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetStore();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns 200 with cards, meals, close and voiceLine", async () => {
    store.meals = [
      meal({ id: "a", name: "Idli", mealType: "Breakfast", nutrients: { ...emptyNutrients(), calories: 240, protein: 8 } }),
      meal({ id: "b", name: "Dal rice", mealType: "Lunch", nutrients: { ...emptyNutrients(), calories: 500, protein: 20 } }),
    ];
    store.profile = profile;

    const res = await GET(req("date=2026-07-05"));
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.date).toBe("2026-07-05");
    expect(body).toHaveProperty("cards.food");
    expect(body).toHaveProperty("cards.move");
    expect(body).toHaveProperty("cards.mind");
    expect(body).toHaveProperty("cards.skin");
    expect(body).toHaveProperty("close");
    expect(body).toHaveProperty("voiceLine.text");
    expect(Array.isArray(body.meals)).toBe(true);
    expect(body.meals.map((m: { mealType: string }) => m.mealType)).toEqual(["Breakfast", "Lunch"]);
    expect(body.meals[0].totalKcal).toBe(240);
  });

  it("defaults to today when no date param is supplied", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-10T08:00:00.000Z"));
    const body = await (await GET(req())).json();
    expect(body.date).toBe("2026-06-10");
  });

  it("food tick is true when distinct meals ≥ expectedMeals", async () => {
    store.meals = [
      meal({ id: "a", mealType: "Breakfast" }),
      meal({ id: "b", mealType: "Lunch" }),
      meal({ id: "c", mealType: "Dinner" }),
    ];
    store.profile = profile; // expectedMeals: 3
    const body = await (await GET(req())).json();
    expect(body.cards.food.tick).toBe(true);
    expect(body.close.food).toBe(true);
    expect(body.cards.food.mealsIn).toBe(3);
  });

  it("empty day returns all-false ticks and empty meals", async () => {
    store.profile = profile;
    const body = await (await GET(req())).json();
    expect(body.close).toEqual({ food: false, move: false, mind: false, skin: false, closed: false });
    expect(body.cards.food.tick).toBe(false);
    expect(body.cards.move.tick).toBe(false);
    expect(body.cards.mind.tick).toBe(false);
    expect(body.cards.skin.tick).toBe(false);
    expect(body.meals).toEqual([]);
  });

  it("derives the phase word from cycle entries", async () => {
    // Period started 15 days ago → cycleDay 16, Luteal (default 34-day cycle).
    const start = new Date();
    start.setDate(start.getDate() - 15);
    const startStr = start.toISOString().slice(0, 10);
    store.cycleEntries = [
      {
        id: "c1", cycleNumber: 3, periodStart: startStr, periodEnd: null,
        periodLength: 4, cycleLength: 0, currentPhase: "Menstrual",
        symptoms: [], notes: "",
      },
    ];
    const body = await (await GET(req())).json();
    expect(typeof body.phaseWord).toBe("string");
    expect(body.phaseWord).toMatch(/^(Menstrual|Follicular|Ovulation|Luteal) \d+$/);
  });

  it("returns 500 when the storage read throws", async () => {
    const { getRequestStorage } = await import("@/lib/storage/request");
    vi.mocked(getRequestStorage).mockRejectedValueOnce(new Error("Notion down"));
    const res = await GET(req());
    expect(res.status).toBe(500);
    expect(await res.json()).toHaveProperty("error");
  });
});
