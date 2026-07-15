import { z } from "zod";

// POST /api/weight — { weightKg, date? }. weightKg is a sanity band (20–300
// kg covers the plausible adult range with margin) — this is validation, not
// a health judgement. `date` defaults to today in the route when omitted.
export const weightPostSchema = z
  .object({
    weightKg: z.number().min(20).max(300),
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
  })
  .passthrough();

// GET /api/weight?start&end — both required, same YYYY-MM-DD shape as POST's
// optional date.
export const weightGetSchema = z.object({
  start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
