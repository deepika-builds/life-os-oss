import { z } from "zod";

const workoutSchema = z
  .object({
    type: z.string().optional(),
    duration: z.number().optional(),
    calories: z.number().optional(),
    avgHeartRate: z.number().optional(),
    maxHeartRate: z.number().optional(),
  })
  .passthrough();

// POST /api/fitness — all numeric fields optional; the route defaults missing
// values to 0. Coerce numbers so string-y payloads (e.g. from forms) still pass.
export const fitnessPostSchema = z
  .object({
    date: z.string().optional(),
    steps: z.coerce.number().optional(),
    activeCalories: z.coerce.number().optional(),
    restingCalories: z.coerce.number().optional(),
    workouts: z.array(workoutSchema).optional(),
    moveRingPercent: z.coerce.number().optional(),
    exerciseRingPercent: z.coerce.number().optional(),
    standRingPercent: z.coerce.number().optional(),
    vo2Max: z.coerce.number().optional(),
  })
  .passthrough();

// POST /api/health/apple-sync — the iOS Shortcut may send numbers as strings
// (or odd values), and the route already coerces everything via Number(...) and
// tolerates a missing/empty body. To avoid rejecting real Shortcut payloads we
// only require the body to be an object; field-level coercion stays in the
// route. `date` must be a string if present.
export const appleSyncSchema = z
  .object({
    date: z.string().optional(),
    workouts: z.array(z.unknown()).optional(),
  })
  .passthrough();
