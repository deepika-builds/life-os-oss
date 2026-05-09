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
];
