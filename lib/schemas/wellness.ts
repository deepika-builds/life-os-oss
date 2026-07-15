import { z } from "zod";

// POST /api/wellness — create-or-update mood/journal/meditation entry. The
// route defaults every missing field, so all are optional. moodScore is stored
// as-is (the lib accepts string), so accept number or string.
export const wellnessPostSchema = z
  .object({
    date: z.string().optional(),
    moodScore: z.union([z.string(), z.number()]).optional(),
    moodTags: z.array(z.string()).optional(),
    journalEntry: z.string().optional(),
    journalPrompt: z.string().optional(),
    meditationDone: z.boolean().optional(),
    meditationDuration: z.number().optional(),
    meditationType: z.string().optional(),
    cyclePhase: z.string().optional(),
  })
  .passthrough();

// GET /api/wellness?start&end — range mode (slim moods payload for trends).
// Both required, same YYYY-MM-DD shape as weightGetSchema.
export const wellnessRangeSchema = z.object({
  start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
