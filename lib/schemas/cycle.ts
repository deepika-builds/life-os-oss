import { z } from "zod";

// POST /api/cycle — action-driven. Body always carries an `action`; the
// `log_daily` action additionally reads `mood` and `symptoms`. Keep extra
// keys with passthrough so future actions don't break.
export const cyclePostSchema = z
  .object({
    action: z.string(),
    mood: z.string().optional(),
    symptoms: z.array(z.string()).optional(),
  })
  .passthrough();
