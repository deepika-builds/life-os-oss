import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { emptyNutrients } from "@/lib/constants";
import { _setBackendForTests, cacheInvalidate } from "@/lib/cache";
import type {
  DailyNutritionLog,
  HealthProfile,
  WeightEntry,
} from "@/lib/types";
import type { CycleEntry } from "@/lib/cycle";
import type { FitnessEntry } from "@/lib/fitness";
import type { WellnessEntry, MoodScore, MoodTag } from "@/lib/wellness";
import type { SkincareEntry } from "@/lib/skincare";

// ── Storage mock (day-summary pattern: mock the request resolver) ───────────
//
// One module-level storage object whose methods RESPECT their arguments
// (slice on limit, filter on range) — mocks that ignore args mask window
// bugs (executor briefing). Tests reconfigure the `store` fixture per case.

const store = {
  meals: [] as DailyNutritionLog[],
  fitness: [] as FitnessEntry[],
  wellness: [] as WellnessEntry[],
  skincare: [] as SkincareEntry[],
  cycles: [] as CycleEntry[],
  weights: [] as WeightEntry[],
  profile: null as HealthProfile | null,
  weightConfigured: true,
};

function plusDays(date: string, delta: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

const storageMock = {
  getNutritionRange: vi.fn(async (start: string, end: string) =>
    store.meals.filter((m) => m.date >= start && m.date <= end)
  ),
  getWeekFitness: vi.fn(async (start: string) => {
    const end = plusDays(start, 6);
    return store.fitness.filter((f) => f.date >= start && f.date <= end);
  }),
  getRecentWellnessEntries: vi.fn(async (limit = 30) =>
    store.wellness.slice(0, limit)
  ),
  getRecentSkincareEntries: vi.fn(async (limit = 30) =>
    store.skincare.slice(0, limit)
  ),
  getCycleEntries: vi.fn(async (limit = 10) => store.cycles.slice(0, limit)),
  getWeightEntries: vi.fn(async (start: string, end: string) =>
    store.weights.filter((w) => w.date >= start && w.date <= end)
  ),
  isWeightLogConfigured: vi.fn(async () => store.weightConfigured),
  getHealthProfile: vi.fn(async () => store.profile),
};

vi.mock("@/lib/storage/request", () => ({
  getRequestStorage: vi.fn(async () => storageMock),
}));

// Hosted-mode cache-scope tests control "who is signed in" through this mock
// (the route imports it dynamically only when NEXT_PUBLIC_SUPABASE_URL is
// set, so the self-host tests never touch it) — same setup as the trends
// C1-regression suite.
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabase: vi.fn(),
}));

import { GET } from "@/app/api/recap/route";
import { getRequestStorage } from "@/lib/storage/request";
import { createServerSupabase } from "@/lib/supabase/server";

// ── Fixtures ─────────────────────────────────────────────────────────────
// Week under test: Mon 2026-07-06 .. Sun 2026-07-12; wall clock frozen at
// 2026-07-15 (a Wednesday) so "today"'s default week is 2026-07-13.

const START = "2026-07-06";
const END = "2026-07-12";

const APP = "https://app.example.com";
function req(params = ""): NextRequest {
  return new NextRequest(`${APP}/api/recap${params ? `?${params}` : ""}`);
}

let nextId = 1;

function meal(date: string, calories: number, protein: number): DailyNutritionLog {
  return {
    id: `m${nextId++}`,
    date,
    mealType: "Lunch",
    inputMethod: "Manual",
    nutrients: { ...emptyNutrients(), calories, protein },
  };
}

function fitnessEntry(date: string, steps: number): FitnessEntry {
  return {
    id: `f${nextId++}`,
    date,
    steps,
    activeCalories: 0,
    restingCalories: 0,
    workouts: [],
    moveRingPercent: 0,
    exerciseRingPercent: 0,
    standRingPercent: 0,
    vo2Max: 0,
  };
}

function wellnessEntry(
  date: string,
  moodScore: MoodScore | "",
  moodTags: MoodTag[] = []
): WellnessEntry {
  return {
    id: `w${nextId++}`,
    date,
    time: "09:00",
    moodScore,
    moodTags,
    journalEntry: "",
    journalPrompt: "",
    meditationDone: false,
    meditationDuration: 0,
    meditationType: "",
    cyclePhase: "",
  };
}

function skincareEntry(date: string, amDone: boolean, pmDone: boolean): SkincareEntry {
  return {
    id: `s${nextId++}`,
    date,
    amDone,
    amProducts: [],
    pmDone,
    pmProducts: [],
    skinNotes: "",
  };
}

function cycleEntry(periodStart: string, periodEnd: string | null): CycleEntry {
  return {
    id: `c${nextId++}`,
    cycleNumber: 1,
    periodStart,
    periodEnd,
    periodLength: 4,
    cycleLength: 0,
    currentPhase: "",
    symptoms: [],
    notes: "",
  };
}

function weightEntry(date: string, weightKg: number): WeightEntry {
  return { id: `wt${nextId++}`, date, weightKg };
}

const profile: HealthProfile = {
  id: "p1",
  weight: 60, height: 165, age: 28,
  bodyFatPercent: 20, muscleMass: 45, bmr: 1400, tdee: 1700,
  calorieTarget: 1800, proteinTarget: 100, satFatLimit: 15,
  stepGoal: 10_000, targetWeight: 55, targetBodyFatPercent: 18,
  expectedMeals: 3,
};

function resetStore(): void {
  store.meals = [];
  store.fitness = [];
  store.wellness = [];
  store.skincare = [];
  store.cycles = [];
  store.weights = [];
  store.profile = null;
  store.weightConfigured = true;
}

/** Fill every domain with in-window data (plus out-of-window noise). */
function seedFullWeek(): void {
  store.meals = [
    meal("2026-07-06", 500, 25),
    meal("2026-07-07", 700, 35),
    // Out-of-window noise — the range-respecting mock must exclude it.
    meal("2026-07-13", 9999, 999),
  ];
  store.fitness = [fitnessEntry("2026-07-06", 8000), fitnessEntry("2026-07-08", 6000)];
  store.wellness = [
    wellnessEntry("2026-07-06", "4", ["Calm", "Happy"]),
    wellnessEntry("2026-07-09", "", ["Calm"]),
  ];
  store.skincare = [
    skincareEntry("2026-07-06", true, false),
    skincareEntry("2026-07-07", false, false), // neither done → no routine day
  ];
  store.cycles = [cycleEntry("2026-07-06", "2026-07-09")];
  store.weights = [weightEntry("2026-07-06", 60), weightEntry("2026-07-12", 59.4)];
  store.profile = profile;
}

// ── Tests (self-host mode) ───────────────────────────────────────────────

describe("GET /api/recap", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    resetStore();
    _setBackendForTests(null);
    await cacheInvalidate("recap:");
    vi.useFakeTimers();
    // 06:00Z = 11:30 IST — "today" is 2026-07-15 (Wednesday) in the user TZ.
    vi.setSystemTime(new Date("2026-07-15T06:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("400s on an invalid date string (rollover date)", async () => {
    const res = await GET(req("start=2026-02-30"));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Invalid date" });
  });

  it("400s when start is not a Monday", async () => {
    const res = await GET(req("start=2026-07-07")); // a Tuesday
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Start must be a Monday" });
  });

  it("400s on a future Monday", async () => {
    const res = await GET(req("start=2026-07-20")); // next week
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Start can't be in the future" });
  });

  it("allows the in-progress week when today IS Monday (start === today)", async () => {
    // Regression pin (spec review): the future-start guard must be a strict
    // `>` — a `>=` would 400 EVERY default request made on a Monday, since
    // mondayOf(today) === today that day.
    vi.setSystemTime(new Date("2026-07-13T06:00:00.000Z")); // Monday, 11:30 IST

    const res = await GET(req("start=2026-07-13"));
    expect(res.status).toBe(200);
    const { recap } = await res.json();
    expect(recap.start).toBe("2026-07-13");
    expect(recap.end).toBe("2026-07-19");

    // The default (no-param) start resolves to that same Monday and must
    // succeed too — this is the everyday "open the sheet on Monday" path.
    const defRes = await GET(req());
    expect(defRes.status).toBe(200);
    const { recap: defRecap } = await defRes.json();
    expect(defRecap.start).toBe("2026-07-13");
  });

  it("falls back to day-summary's default protein target when there is no profile", async () => {
    seedFullWeek();
    store.profile = null;

    const res = await GET(req(`start=${START}`));
    expect(res.status).toBe(200);
    const { recap } = await res.json();
    // Day-summary parity: no profile → defaultTargets() (protein 90), the
    // same fallback every other surface shows — never a null target.
    expect(recap.food.proteinTarget).toBe(90);
  });

  it("defaults start to the Monday of the current week", async () => {
    const res = await GET(req());
    expect(res.status).toBe(200);
    const { recap } = await res.json();
    expect(recap.start).toBe("2026-07-13");
    expect(recap.end).toBe("2026-07-19");
    // The in-progress week is valid — reads span the full [Mon, Sun] window.
    expect(storageMock.getNutritionRange).toHaveBeenCalledWith(
      "2026-07-13",
      "2026-07-19"
    );
  });

  it("returns the full WeekRecap shape and passes window/limit args to every read", async () => {
    seedFullWeek();
    const res = await GET(req(`start=${START}`));
    expect(res.status).toBe(200);
    const { recap } = await res.json();

    expect(recap.start).toBe(START);
    expect(recap.end).toBe(END);
    // Out-of-window 9999-kcal meal excluded: averages over the 2 logged days.
    expect(recap.food).toEqual({
      daysLogged: 2,
      avgKcal: 600,
      avgProtein: 30,
      proteinTarget: 100, // from the profile via the day-summary targets source
    });
    expect(recap.move).toEqual({ totalSteps: 14_000, daysWithData: 2, workouts: 0 });
    expect(recap.mind).toEqual({ moodAvg: 4, moodCount: 1, topTags: ["Calm", "Happy"] });
    expect(recap.skin).toEqual({ routineDays: 1 });
    expect(recap.cycle).toMatchObject({ periodDaysInWeek: 4 });
    expect(recap.weight).toEqual({ deltaKg: -0.6, count: 2 });

    // Read contract: exact args per the spec's route bullet.
    expect(storageMock.getNutritionRange).toHaveBeenCalledWith(START, END);
    expect(storageMock.getWeekFitness).toHaveBeenCalledWith(START);
    expect(storageMock.getRecentWellnessEntries).toHaveBeenCalledWith(60);
    expect(storageMock.getRecentSkincareEntries).toHaveBeenCalledWith(31);
    expect(storageMock.getCycleEntries).toHaveBeenCalledWith(12);
    expect(storageMock.getWeightEntries).toHaveBeenCalledWith(START, END);
  });

  it("degrades ONE failing read to that domain's null — not a 500", async () => {
    seedFullWeek();
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    storageMock.getRecentWellnessEntries.mockRejectedValueOnce(
      new Error("wellness store down")
    );

    const res = await GET(req(`start=${START}`));
    expect(res.status).toBe(200);
    const { recap } = await res.json();

    expect(recap.mind).toBeNull(); // broken store → quiet null domain
    expect(recap.food).not.toBeNull(); // the rest of the digest survives
    expect(recap.move).not.toBeNull();
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it("still 200s with all-null domains when EVERY read fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const down = new Error("store down");
    storageMock.getNutritionRange.mockRejectedValueOnce(down);
    storageMock.getWeekFitness.mockRejectedValueOnce(down);
    storageMock.getRecentWellnessEntries.mockRejectedValueOnce(down);
    storageMock.getRecentSkincareEntries.mockRejectedValueOnce(down);
    storageMock.getCycleEntries.mockRejectedValueOnce(down);
    storageMock.isWeightLogConfigured.mockRejectedValueOnce(down);
    storageMock.getHealthProfile.mockRejectedValueOnce(down);

    const res = await GET(req(`start=${START}`));
    expect(res.status).toBe(200);
    const { recap } = await res.json();
    expect(recap).toEqual({
      start: START,
      end: END,
      food: null,
      move: null,
      mind: null,
      skin: null,
      cycle: null,
      weight: null,
    });
    errorSpy.mockRestore();
  });

  it("skips the weight read entirely when the weight store is unconfigured", async () => {
    seedFullWeek();
    store.weightConfigured = false;

    const res = await GET(req(`start=${START}`));
    expect(res.status).toBe(200);
    const { recap } = await res.json();

    expect(storageMock.getWeightEntries).not.toHaveBeenCalled();
    expect(recap.weight).toBeNull(); // [] input → <2 entries → null
    expect(recap.food).not.toBeNull(); // other domains unaffected
  });

  it("serves a repeat request from the 60s cache without re-reading storage", async () => {
    seedFullWeek();
    await GET(req(`start=${START}`));
    expect(storageMock.getNutritionRange).toHaveBeenCalledTimes(1);

    const res = await GET(req(`start=${START}`));
    expect(res.status).toBe(200);
    const { recap } = await res.json();
    expect(recap.food.avgKcal).toBe(600);
    expect(storageMock.getNutritionRange).toHaveBeenCalledTimes(1); // cache hit
  });

  it("500s with a safe message when the storage resolver itself throws", async () => {
    vi.mocked(getRequestStorage).mockRejectedValueOnce(new Error("boom"));
    const res = await GET(req(`start=${START}`));
    expect(res.status).toBe(500);
    expect(await res.json()).toHaveProperty("error");
  });
});

// ── Hosted (multi-tenant) mode — cache-key scoping regression ──────────────
//
// Same lesson as the trends C1 finding: lib/cache.ts is a SHARED cache, so
// the recap key must be scoped per-user in hosted mode or user B gets user
// A's cached week within the TTL. Mutation-verified: the store fixture is
// mutated between requests, so a cross-tenant (or stale-user) cache hit
// would surface as the wrong kcal value.
describe("GET /api/recap (hosted / multi-tenant mode) — cache scoping", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    resetStore();
    _setBackendForTests(null);
    await cacheInvalidate("recap:");
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-15T06:00:00.000Z"));
  });

  afterEach(() => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    vi.useRealTimers();
  });

  function mockSignedInAs(userId: string | null): void {
    vi.mocked(createServerSupabase).mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: userId ? { id: userId } : null },
          error: null,
        }),
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
  }

  it("does not serve user A's cached recap to user B", async () => {
    mockSignedInAs("user-a");
    store.meals = [meal(START, 100, 5)];
    const bodyA = await (await GET(req(`start=${START}`))).json();
    expect(bodyA.recap.food.avgKcal).toBe(100);

    mockSignedInAs("user-b");
    store.meals = [meal(START, 200, 10)];
    const bodyB = await (await GET(req(`start=${START}`))).json();

    // An unscoped `recap:<start>` key (the C1 bug shape) would hand user B
    // the cached kcal=100 payload instead of their own data.
    expect(bodyB.recap.food.avgKcal).toBe(200);
    expect(storageMock.getNutritionRange).toHaveBeenCalledTimes(2);
  });

  it("still caches per-user within one hosted session (scoping doesn't disable caching)", async () => {
    mockSignedInAs("user-a");
    store.meals = [meal(START, 300, 15)];
    await GET(req(`start=${START}`));
    expect(storageMock.getNutritionRange).toHaveBeenCalledTimes(1);

    // Mutate the backing store: a real cache hit must still return the OLD
    // payload without a second read.
    store.meals = [meal(START, 900, 45)];
    const body = await (await GET(req(`start=${START}`))).json();
    expect(body.recap.food.avgKcal).toBe(300);
    expect(storageMock.getNutritionRange).toHaveBeenCalledTimes(1);
  });

  it("skips the cache entirely when hosted but unauthenticated", async () => {
    mockSignedInAs(null);
    store.meals = [meal(START, 400, 20)];
    await GET(req(`start=${START}`));
    store.meals = [meal(START, 500, 25)];
    const body = await (await GET(req(`start=${START}`))).json();

    // No scope → no cache key → both requests hit storage and the second
    // reflects the mutated store.
    expect(body.recap.food.avgKcal).toBe(500);
    expect(storageMock.getNutritionRange).toHaveBeenCalledTimes(2);
  });
});
