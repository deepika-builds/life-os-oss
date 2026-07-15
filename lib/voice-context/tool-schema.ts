// Single source of truth for voice agent tools.
// Shapes are JSON Schema (lowercase types) — adapters translate per provider.

export interface ToolSchema {
  name: string;
  description: string;
  parameters: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
  };
}

export const TOOLS: ToolSchema[] = [
  {
    name: "get_today_summary",
    description:
      "Get today's nutrition log summary: calories consumed, macros consumed, and the list of meals already logged today. Call this at the start of any nutrition-related question.",
    parameters: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "get_remaining_macros",
    description:
      "Get the remaining calories, protein, carbs, fat, and fiber for today vs the user's daily targets. Use this when the user asks what they have left for the day or what they should eat next.",
    parameters: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "get_cycle_today",
    description:
      "Get the user's menstrual cycle status for today: phase (Menstrual/Follicular/Ovulation/Luteal), cycle day, mood, and phase-specific guidance for nutrition, workouts, and wellness. Call before suggesting meals or workouts so suggestions match the cycle phase.",
    parameters: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "get_steps_today",
    description:
      "Get today's step count, active calories, and progress vs the user's daily step goal. Use this to nudge the user about walking if they're behind on steps.",
    parameters: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "get_recent_meals",
    description:
      "Get meals logged in the last N days (default 3, max 7), grouped by date. Use to reference what she ate yesterday or earlier this week — e.g. avoid suggesting the same dinner two nights running, or remind her she had a heavy breakfast.",
    parameters: {
      type: "object",
      properties: {
        days: { type: "number", description: "How many recent days, 1-7. Default 3." },
      },
    },
  },
  {
    name: "get_my_food_patterns",
    description:
      "Get the user's actual food preferences derived from her past 14 days of meal logs — top frequent foods, average daily calories/protein. Call this when suggesting meals so suggestions match what she actually eats, not just what's in the food library. Better signal than the library for personalisation.",
    parameters: {
      type: "object",
      properties: {
        days: { type: "number", description: "Window in days, 7-30. Default 14." },
      },
    },
  },
  {
    name: "suggest_meal_options",
    description:
      "Get 2-3 meal ideas matching the user's remaining macros and current cycle phase. Use this when the user asks 'what should I eat?' for a specific meal.",
    parameters: {
      type: "object",
      properties: {
        meal_type: {
          type: "string",
          enum: ["Breakfast", "Lunch", "Dinner", "Snack"],
          description: "Which meal to suggest",
        },
        notes: {
          type: "string",
          description:
            "Optional preferences from the user, e.g. 'something warm', 'high protein', 'vegetarian only'",
        },
      },
      required: ["meal_type"],
    },
  },
  {
    name: "log_meal",
    description:
      "Log a meal to the user's nutrition tracker. ONLY call after the user explicitly confirms with words like 'yes', 'log it', 'done', or 'that's it'. Never call right after hearing food items — always confirm first.",
    parameters: {
      type: "object",
      properties: {
        message: { type: "string", description: "Brief one-line summary shown to user before logging" },
        mealType: {
          type: "string",
          enum: ["Breakfast", "Lunch", "Dinner", "Snack"],
        },
        meals: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              calories: { type: "number" },
              protein: { type: "number" },
              carbs: { type: "number" },
              fat: { type: "number" },
              fiber: { type: "number" },
              saturatedFat: { type: "number" },
            },
            required: ["name", "calories", "protein", "carbs", "fat", "fiber", "saturatedFat"],
          },
        },
      },
      required: ["message", "mealType", "meals"],
    },
  },
  {
    name: "search_food_library",
    description:
      "Search the user's saved food library and the bundled nutrition index by name. Instant and accurate — ALWAYS prefer this over guessing nutrition for foods the user has eaten before. Returns per-portion nutrition.",
    parameters: {
      type: "object",
      properties: { query: { type: "string", description: "Food name to search, e.g. 'dal' or 'paneer paratha'" } },
      required: ["query"],
    },
  },
  {
    name: "log_wellness",
    description: "Save today's mood / journal / meditation to the wellness log. Confirm with the user verbally BEFORE calling.",
    parameters: {
      type: "object",
      properties: {
        mood_score: { type: "number", description: "1 (rough) to 5 (great)" },
        journal_entry: { type: "string", description: "One-line journal note in the user's words" },
        meditation_done: { type: "boolean" },
        meditation_minutes: { type: "number" },
      },
    },
  },
  {
    name: "log_workout",
    description: "Add a workout to today's fitness log. Confirm type and duration verbally BEFORE calling.",
    parameters: {
      type: "object",
      properties: {
        workout_type: { type: "string", enum: ["Walk", "Run", "Gym", "Yoga", "Other"] },
        duration_minutes: { type: "number" },
        calories: { type: "number", description: "Estimated calories burned, omit if unknown" },
      },
      required: ["workout_type", "duration_minutes"],
    },
  },
  {
    name: "log_cycle_event",
    description: "Record a cycle event: period started, period ended, or today's mood/symptoms. Confirm verbally BEFORE calling.",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["period_started", "period_ended", "log_daily"] },
        mood: { type: "string" },
        symptoms: { type: "array", items: { type: "string" } },
      },
      required: ["action"],
    },
  },
];
