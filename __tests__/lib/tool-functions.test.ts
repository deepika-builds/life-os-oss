import { describe, it, expect, vi, beforeEach } from "vitest";
import { executeTool, isLogMealHandoff } from "@/lib/voice-context/tool-functions";
import { localDateString } from "@/lib/date";
import { wellnessPostSchema } from "@/lib/schemas/wellness";
import { cyclePostSchema } from "@/lib/schemas/cycle";
import { fitnessPostSchema } from "@/lib/schemas/fitness";

const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
const jsonRes = (data: unknown, ok = true, status = 200) =>
  ({ ok, status, json: async () => data }) as Response;

describe("search_food_library", () => {
  it("GETs /api/foods/search and condenses results", async () => {
    fetchMock.mockResolvedValueOnce(jsonRes([
      { name: "Dal", portionDescription: "1 katori", matchedFoodId: "abc", source: "library",
        nutrients: { calories: 180, protein: 9, carbs: 25, fat: 4, fiber: 6, saturatedFat: 1 } },
    ]));
    const r = await executeTool("search_food_library", { query: "dal" });
    expect(fetchMock.mock.calls[0][0]).toBe("/api/foods/search?q=dal");
    expect(r).toMatchObject({ results: [{ name: "Dal", calories: 180, protein_g: 9, portion: "1 katori", in_library: true }] });
  });
  it("log_meal still returns a handoff", async () => {
    const r = await executeTool("log_meal", { message: "m", mealType: "Lunch", meals: [] });
    expect(isLogMealHandoff(r)).toBe(true);
  });
});

describe("log_wellness", () => {
  it("merges into an existing entry: GET then POST full entry with overlaid fields", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonRes({
        entry: {
          moodScore: "3",
          moodTags: ["Calm", "Focused"],
          journalEntry: "yesterday-ish note",
          journalPrompt: "How are you?",
          meditationDone: true,
          meditationDuration: 10,
          meditationType: "Guided",
          cyclePhase: "Luteal",
        },
        streaks: {},
        prompt: "How are you?",
      }))
      .mockResolvedValueOnce(jsonRes({ id: "w1", updated: true }));
    const r = await executeTool("log_wellness", { mood_score: 4, journal_entry: "good day" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    // GET must be date-scoped: a UTC server would otherwise return the prior
    // day's entry to an ahead-of-UTC client and merge it into today.
    expect(fetchMock.mock.calls[0][0]).toBe(`/api/wellness?date=${localDateString()}`);
    const [url, init] = fetchMock.mock.calls[1];
    expect(url).toBe("/api/wellness");
    const body = JSON.parse(init.body);
    // overlaid fields
    expect(body.moodScore).toBe("4");
    expect(body.journalEntry).toBe("good day");
    // carried-over fields, not wiped
    expect(body.moodTags).toEqual(["Calm", "Focused"]);
    expect(body.meditationDone).toBe(true);
    expect(body.meditationDuration).toBe(10);
    expect(body.meditationType).toBe("Guided");
    expect(body.cyclePhase).toBe("Luteal");
    expect(wellnessPostSchema.safeParse(body).success).toBe(true);
    expect(r).toMatchObject({ saved: true });
  });

  it("works when no wellness entry exists yet", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonRes({ entry: null, streaks: {}, prompt: "" }))
      .mockResolvedValueOnce(jsonRes({ id: "w1", updated: false }));
    const r = await executeTool("log_wellness", { mood_score: 2 });
    const body = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(body.moodScore).toBe("2");
    expect(body.moodTags).toEqual([]);
    expect(body.journalEntry).toBe("");
    expect(wellnessPostSchema.safeParse(body).success).toBe(true);
    expect(r).toMatchObject({ saved: true });
  });

  it("clamps out-of-range mood scores into the 1-5 select range", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonRes({ entry: null, streaks: {}, prompt: "" }))
      .mockResolvedValueOnce(jsonRes({ id: "w1", updated: false }));
    await executeTool("log_wellness", { mood_score: 9 });
    const body = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(body.moodScore).toBe("5");
  });

  it("propagates a failed GET instead of writing a partial/wiping body", async () => {
    fetchMock.mockRejectedValueOnce(new Error("network down"));
    await expect(executeTool("log_wellness", { mood_score: 4 })).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("log_workout", () => {
  it("merges into today's entry: GET then POST full entry with appended workout", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonRes({ today: { steps: 5000, activeCalories: 200, restingCalories: 1400,
        workouts: [{ type: "Walk", duration: 20, calories: 80 }],
        moveRingPercent: 40, exerciseRingPercent: 30, standRingPercent: 50, vo2Max: 38 } }))
      .mockResolvedValueOnce(jsonRes({ id: "f1" }));
    const r = await executeTool("log_workout", { workout_type: "Yoga", duration_minutes: 30 });
    const [url, init] = fetchMock.mock.calls[1];
    expect(url).toBe("/api/fitness");
    const body = JSON.parse(init.body);
    expect(body.steps).toBe(5000);            // preserved, not wiped
    expect(body.workouts).toHaveLength(2);
    expect(body.workouts[1]).toMatchObject({ type: "Yoga", duration: 30 });
    expect(fitnessPostSchema.safeParse(body).success).toBe(true);
    expect(r).toMatchObject({ saved: true });
  });
  it("works when no fitness entry exists yet", async () => {
    fetchMock.mockResolvedValueOnce(jsonRes({ today: null })).mockResolvedValueOnce(jsonRes({ id: "f1" }));
    const r = await executeTool("log_workout", { workout_type: "Run", duration_minutes: 25 });
    const body = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(body.workouts).toEqual([{ type: "Run", duration: 25, calories: 0 }]);
    expect(r).toMatchObject({ saved: true });
  });
  it("coerces unknown workout type to Other", async () => {
    fetchMock.mockResolvedValueOnce(jsonRes({ today: null })).mockResolvedValueOnce(jsonRes({ id: "f1" }));
    await executeTool("log_workout", { workout_type: "Zumba", duration_minutes: 45 });
    const body = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(body.workouts[0].type).toBe("Other");
  });
  it("propagates a failed GET instead of POSTing a zeroed-out row", async () => {
    fetchMock.mockRejectedValueOnce(new Error("network down"));
    await expect(executeTool("log_workout", { workout_type: "Run", duration_minutes: 25 })).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("log_cycle_event", () => {
  it("log_daily merges into today's entry: keeps existing mood, unions symptoms", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonRes({
        status: { currentPhase: "Luteal", cycleDay: 20, daysUntilPeriod: 5 },
        guidance: null,
        todayMood: "tired",
        todaySymptoms: ["bloating"],
        entries: [],
      }))
      .mockResolvedValueOnce(jsonRes({ ok: true }));
    const r = await executeTool("log_cycle_event", { action: "log_daily", symptoms: ["cramps"] });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/cycle");
    const [url, init] = fetchMock.mock.calls[1];
    expect(url).toBe("/api/cycle");
    const body = JSON.parse(init.body);
    expect(body.mood).toBe("tired"); // kept, not overwritten
    expect(body.symptoms.sort()).toEqual(["bloating", "cramps"].sort()); // union
    expect(cyclePostSchema.safeParse(body).success).toBe(true);
    expect(r).toMatchObject({ saved: true });
  });

  it("log_daily overlays a new mood when the voice args provide one", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonRes({ status: null, guidance: null, todayMood: "tired", todaySymptoms: [], entries: [] }))
      .mockResolvedValueOnce(jsonRes({ ok: true }));
    await executeTool("log_cycle_event", { action: "log_daily", mood: "energetic" });
    const body = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(body.mood).toBe("energetic");
  });

  it("log_daily propagates a failed GET instead of replacing the symptom list", async () => {
    fetchMock.mockRejectedValueOnce(new Error("network down"));
    await expect(executeTool("log_cycle_event", { action: "log_daily", symptoms: ["cramps"] })).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("period_started POSTs directly without a GET", async () => {
    fetchMock.mockResolvedValueOnce(jsonRes({ id: "c1", cycleNumber: 2 }));
    const r = await executeTool("log_cycle_event", { action: "period_started" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/cycle");
    expect(JSON.parse(init.body)).toMatchObject({ action: "period_started" });
    expect(r).toMatchObject({ saved: true });
  });

  it("period_ended POSTs directly without a GET", async () => {
    fetchMock.mockResolvedValueOnce(jsonRes({ periodEnd: "2026-07-10", periodLength: 5 }));
    const r = await executeTool("log_cycle_event", { action: "period_ended" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(r).toMatchObject({ saved: true });
  });

  it("rejects unknown actions without fetching", async () => {
    const r = await executeTool("log_cycle_event", { action: "explode" });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(r).toHaveProperty("error");
  });
});
