import { z } from "zod";

// POST /api/cycle — action-driven. Body always carries an `action`; the
// `log_daily` action additionally reads `mood` and `symptoms`. Keep extra
// keys with passthrough so future actions don't break.
export const cyclePostSchema = z
  .object({
    action: z.string(),
    mood: z.string().optional(),
    symptoms: z.array(z.string()).optional(),
    /** Optional override for period_started / period_ended — "YYYY-MM-DD". */
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  })
  .passthrough();

// PATCH /api/cycle/[id] — history editor. Both fields optional (date-shape
// regex only — real calendar validity, e.g. rejecting "2026-13-40", is a
// NaN-first check at the route layer, not here), but at least one must be
// present.
export const cyclePatchSchema = z
  .object({
    periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  })
  .refine((data) => data.periodStart !== undefined || data.periodEnd !== undefined, {
    message: "At least one of periodStart or periodEnd is required",
  });
