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
    case "log_meal":
      return { __handoff: "log_meal", args: args as unknown as LogMealArgs };
    default:
      return { error: `Unknown tool: ${name}` };
  }
}

export function isLogMealHandoff(result: ToolResult | LogMealHandoff): result is LogMealHandoff {
  return (result as LogMealHandoff).__handoff === "log_meal";
}
