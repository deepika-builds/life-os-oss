// Browser-side tool dispatchers. Each function executes a tool by name
// against existing /api/* endpoints and returns a JSON result the model
// can speak about.
//
// Both Gemini Live and OpenAI Realtime adapters call executeTool().

import { localDateString } from "@/lib/date";

export interface ToolResult {
  // Always JSON-serializable. Pass through to model verbatim.
  [k: string]: unknown;
}

const today = () => localDateString();

async function getJSON(url: string): Promise<unknown> {
  const res = await fetch(url, { credentials: "same-origin" });
  if (!res.ok) throw new Error(`${url} → ${res.status}`);
  return res.json();
}

async function postJSON(url: string, body: unknown): Promise<unknown> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${url} → ${res.status}`);
  return res.json();
}

// ── Tool implementations ───────────────────────────────────

async function getTodaySummary(): Promise<ToolResult> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data = (await getJSON(`/api/nutrition/today?date=${today()}`)) as any;
  return {
    date: data.date,
    calories_consumed: Math.round(data.nutrients.calories),
    protein_g: Math.round(data.nutrients.protein),
    carbs_g: Math.round(data.nutrients.carbs),
    fat_g: Math.round(data.nutrients.fat),
    fiber_g: Math.round(data.nutrients.fiber),
    meals: (data.meals || []).map((m: { mealType: string; name?: string; nutrients: { calories: number } }) => ({
      meal_type: m.mealType,
      name: m.name || "(unnamed)",
      calories: Math.round(m.nutrients.calories),
    })),
  };
}

async function getRemainingMacros(): Promise<ToolResult> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data = (await getJSON(`/api/nutrition/today?date=${today()}`)) as any;
  return {
    date: data.date,
    remaining_calories: Math.round(data.remaining.calories),
    remaining_protein_g: Math.round(data.remaining.protein),
    remaining_carbs_g: Math.round(data.remaining.carbs),
    remaining_fat_g: Math.round(data.remaining.fat),
    remaining_fiber_g: Math.round(data.remaining.fiber),
    targets: {
      calories: Math.round(data.targets.calories),
      protein_g: Math.round(data.targets.protein),
      fat_g: Math.round(data.targets.fat),
    },
  };
}

async function getCycleToday(): Promise<ToolResult> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data = (await getJSON(`/api/cycle`)) as any;
  if (!data.status) {
    return { available: false, message: "No cycle data available" };
  }
  return {
    available: true,
    phase: data.status.currentPhase,
    cycle_day: data.status.cycleDay,
    days_until_next_period: data.status.daysUntilPeriod,
    mood_today: data.todayMood || null,
    symptoms_today: data.todaySymptoms || [],
    guidance: data.guidance
      ? {
          mood: data.guidance.mood,
          nutrition: data.guidance.nutrition,
          workout: data.guidance.workout,
        }
      : null,
  };
}

interface FitnessResponse {
  today?: {
    steps?: number;
    activeCalories?: number;
    workouts?: Array<{ type: string; duration: number }>;
  } | null;
}
interface ProfileResponse {
  stepGoal?: number;
}

async function getStepsToday(): Promise<ToolResult> {
  const [fitnessRes, profileRes] = await Promise.all([
    getJSON(`/api/fitness?date=${today()}`).catch(() => ({ today: null })) as Promise<FitnessResponse>,
    getJSON(`/api/health-profile`).catch(() => null) as Promise<ProfileResponse | null>,
  ]);
  const stepGoal = profileRes?.stepGoal || 10000;
  const steps = fitnessRes?.today?.steps ?? 0;
  return {
    steps_today: steps,
    step_goal: stepGoal,
    steps_remaining: Math.max(0, stepGoal - steps),
    active_calories: fitnessRes?.today?.activeCalories ?? 0,
    workouts_today: (fitnessRes?.today?.workouts ?? []).map((w) => ({
      type: w.type,
      duration_min: w.duration,
    })),
  };
}

async function suggestMealOptions(args: { meal_type: string; notes?: string }): Promise<ToolResult> {
  return (await postJSON(`/api/voice/suggest-meal`, {
    mealType: args.meal_type,
    notes: args.notes ?? "",
  })) as ToolResult;
}

async function getRecentMeals(args: { days?: number }): Promise<ToolResult> {
  const days = Math.min(7, Math.max(1, args.days ?? 3));
  return (await getJSON(`/api/voice/recent-meals?days=${days}`)) as ToolResult;
}

async function getMyFoodPatterns(args: { days?: number }): Promise<ToolResult> {
  const days = Math.min(30, Math.max(7, args.days ?? 14));
  return (await getJSON(`/api/voice/food-patterns?days=${days}`)) as ToolResult;
}

interface LogMealArgs {
  message: string;
  mealType: "Breakfast" | "Lunch" | "Dinner" | "Snack";
  meals: Array<{
    name: string;
    calories: number;
    protein: number;
    carbs: number;
    fat: number;
    fiber: number;
    saturatedFat: number;
  }>;
}

async function searchFoodLibrary(args: { query?: string }): Promise<ToolResult> {
  const q = String(args.query ?? "").trim();
  if (!q) return { results: [] };
  const data = (await getJSON(`/api/foods/search?q=${encodeURIComponent(q)}`)) as Array<{
    name: string; portionDescription: string; matchedFoodId?: string; source?: string;
    nutrients: { calories: number; protein: number; carbs: number; fat: number; fiber: number; saturatedFat: number };
  }>;
  return {
    results: (Array.isArray(data) ? data : []).slice(0, 5).map((f) => ({
      name: f.name,
      portion: f.portionDescription,
      calories: Math.round(f.nutrients.calories),
      protein_g: Math.round(f.nutrients.protein),
      carbs_g: Math.round(f.nutrients.carbs),
      fat_g: Math.round(f.nutrients.fat),
      in_library: f.source === "library",
    })),
  };
}

const WORKOUT_TYPES = ["Walk", "Run", "Gym", "Yoga", "Other"] as const;
type VoiceWorkout = { type: (typeof WORKOUT_TYPES)[number]; duration: number; calories: number };

interface FitnessToday {
  steps?: number; activeCalories?: number; restingCalories?: number;
  workouts?: Array<{ type: string; duration: number; calories?: number }>;
  moveRingPercent?: number; exerciseRingPercent?: number; standRingPercent?: number; vo2Max?: number;
}

/** Pure: build the full POST body that appends one workout to today's entry.
 *  POST /api/fitness replaces the day's row, so every field must be carried
 *  over (mirrors app/fitness/page.tsx merge behavior). Exported for tests. */
export function mergeWorkout(todayEntry: FitnessToday | null, workout: VoiceWorkout) {
  const t = todayEntry ?? {};
  return {
    date: today(),
    steps: t.steps ?? 0,
    activeCalories: t.activeCalories ?? 0,
    restingCalories: t.restingCalories ?? 0,
    workouts: [...(t.workouts ?? []), workout],
    moveRingPercent: t.moveRingPercent ?? 0,
    exerciseRingPercent: t.exerciseRingPercent ?? 0,
    standRingPercent: t.standRingPercent ?? 0,
    vo2Max: t.vo2Max ?? 0,
  };
}

interface WellnessEntryLike {
  moodScore?: string;
  moodTags?: string[];
  journalEntry?: string;
  journalPrompt?: string;
  meditationDone?: boolean;
  meditationDuration?: number;
  meditationType?: string;
  cyclePhase?: string;
}
interface WellnessGetResponse {
  entry: WellnessEntryLike | null;
}

/** "4.7" / 9 / -1 → "1".."5" (Notion Select needs a string, and an out-of-range
 *  or fractional model output must still land on a valid option). */
function normalizeMoodScore(raw: unknown): string {
  const n = Math.round(Number(raw));
  const clamped = Math.min(5, Math.max(1, Number.isFinite(n) ? n : 1));
  return String(clamped);
}

/** Pure: build the full POST body for a wellness save. POST /api/wellness
 *  replaces every field on the existing entry, so unset fields must be carried
 *  over from today's entry (mirrors app/wellness/page.tsx merge behavior).
 *  Exported for tests. */
export function mergeWellness(existing: WellnessEntryLike | null, args: Record<string, unknown>) {
  const e = existing ?? {};
  const body: Record<string, unknown> = {
    date: today(),
    moodScore: e.moodScore ?? "",
    moodTags: e.moodTags ?? [],
    journalEntry: e.journalEntry ?? "",
    journalPrompt: e.journalPrompt ?? "",
    meditationDone: e.meditationDone ?? false,
    meditationDuration: e.meditationDuration ?? 0,
    meditationType: e.meditationType ?? "",
    cyclePhase: e.cyclePhase ?? "",
  };
  if (args.mood_score !== undefined) body.moodScore = normalizeMoodScore(args.mood_score);
  if (args.journal_entry) body.journalEntry = String(args.journal_entry);
  if (args.meditation_done !== undefined) body.meditationDone = Boolean(args.meditation_done);
  if (args.meditation_minutes !== undefined) body.meditationDuration = Number(args.meditation_minutes);
  return body;
}

async function logWellness(args: Record<string, unknown>): Promise<ToolResult> {
  // No .catch here: a failed GET must abort the write rather than risk
  // POSTing a body that silently wipes existing wellness fields.
  // Date-scoped so a UTC server doesn't hand back the prior day's entry to an
  // ahead-of-UTC client (e.g. IST before 05:30) and merge it into today.
  const data = (await getJSON(`/api/wellness?date=${today()}`)) as WellnessGetResponse;
  await postJSON("/api/wellness", mergeWellness(data?.entry ?? null, args));
  return { saved: true, summary: "Wellness entry saved for today." };
}

async function logWorkout(args: Record<string, unknown>): Promise<ToolResult> {
  const rawType = String(args.workout_type ?? "Other");
  const type = (WORKOUT_TYPES as readonly string[]).includes(rawType) ? (rawType as VoiceWorkout["type"]) : "Other";
  const workout: VoiceWorkout = { type, duration: Number(args.duration_minutes) || 0, calories: Number(args.calories) || 0 };
  // No .catch here: a failed GET must abort the write rather than POST a
  // zeroed-out row over today's real fitness data (see mergeWorkout).
  const data = (await getJSON(`/api/fitness?date=${today()}`)) as { today?: FitnessToday | null };
  await postJSON("/api/fitness", mergeWorkout(data?.today ?? null, workout));
  return { saved: true, summary: `${workout.type} for ${workout.duration} min logged.` };
}

interface CycleGetResponse {
  todayMood?: string;
  todaySymptoms?: string[];
}

async function logCycleEvent(args: Record<string, unknown>): Promise<ToolResult> {
  const action = String(args.action ?? "");
  if (!["period_started", "period_ended", "log_daily"].includes(action)) {
    return { error: `Unknown cycle action: ${action}` };
  }
  const body: Record<string, unknown> = { action };

  if (action === "log_daily") {
    // No .catch here: a failed GET must abort the write rather than POST a
    // symptom list that replaces (rather than merges into) today's entry.
    const data = (await getJSON(`/api/cycle`)) as CycleGetResponse;
    const mood = args.mood ? String(args.mood) : data?.todayMood || undefined;
    const newSymptoms = Array.isArray(args.symptoms) ? args.symptoms.map(String) : [];
    const merged = Array.from(new Set([...(data?.todaySymptoms ?? []), ...newSymptoms]));
    if (mood) body.mood = mood;
    body.symptoms = merged;
  } else {
    if (args.mood) body.mood = String(args.mood);
    if (Array.isArray(args.symptoms)) body.symptoms = args.symptoms.map(String);
  }

  await postJSON("/api/cycle", body);
  return { saved: true, summary: `Cycle event recorded: ${action.replace("_", " ")}.` };
}

// log_meal is a special case — it returns args back to the UI to show the
// confirm-before-write screen. The actual write happens after the user taps
// "Log Meal" in the confirmation UI, not in this function.
export interface LogMealHandoff {
  __handoff: "log_meal";
  args: LogMealArgs;
}

// ── Dispatcher ──────────────────────────────────────────────

export async function executeTool(
  name: string,
  args: Record<string, unknown> = {}
): Promise<ToolResult | LogMealHandoff> {
  switch (name) {
    case "get_today_summary":
      return await getTodaySummary();
    case "get_remaining_macros":
      return await getRemainingMacros();
    case "get_cycle_today":
      return await getCycleToday();
    case "get_steps_today":
      return await getStepsToday();
    case "suggest_meal_options":
      return await suggestMealOptions(args as { meal_type: string; notes?: string });
    case "get_recent_meals":
      return await getRecentMeals(args as { days?: number });
    case "get_my_food_patterns":
      return await getMyFoodPatterns(args as { days?: number });
    case "search_food_library":
      return await searchFoodLibrary(args as { query?: string });
    case "log_wellness":
      return await logWellness(args);
    case "log_workout":
      return await logWorkout(args);
    case "log_cycle_event":
      return await logCycleEvent(args);
    case "log_meal":
      return { __handoff: "log_meal", args: args as unknown as LogMealArgs };
    default:
      return { error: `Unknown tool: ${name}` };
  }
}

export function isLogMealHandoff(result: ToolResult | LogMealHandoff): result is LogMealHandoff {
  return (result as LogMealHandoff).__handoff === "log_meal";
}
