import { z } from "zod";

// POST /api/voice/process — Gemini text parse. Route requires a non-empty
// string; keep the schema to a present string and let the route enforce the
// trim/type guard it already has.
export const voiceProcessSchema = z
  .object({
    text: z.string(),
  })
  .passthrough();

// POST /api/voice/suggest-meal
export const suggestMealSchema = z
  .object({
    mealType: z.enum(["Breakfast", "Lunch", "Dinner", "Snack"]),
    notes: z.string().optional(),
  })
  .passthrough();

// POST /api/voice/eval-log
// `provider` is interpolated into a filesystem path, so constrain it to the
// known values to avoid path traversal as well as bad data.
export const evalLogSchema = z
  .object({
    provider: z.enum(["gemini", "openai"]),
    event: z.string(),
    payload: z.unknown().optional(),
    ts: z.string().optional(),
  })
  .passthrough();

// POST /api/nutrition/transcribe
export const transcribeSchema = z
  .object({
    audio: z.string(),
    mimeType: z.string().optional(),
  })
  .passthrough();
