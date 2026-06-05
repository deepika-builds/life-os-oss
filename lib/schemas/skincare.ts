import { z } from "zod";

// POST /api/skincare — products are free-form multi-select strings; the route
// defaults missing fields, so everything is optional.
export const skincarePostSchema = z
  .object({
    date: z.string().optional(),
    amDone: z.boolean().optional(),
    pmDone: z.boolean().optional(),
    amProducts: z.array(z.string()).optional(),
    pmProducts: z.array(z.string()).optional(),
    skinNotes: z.string().optional(),
  })
  .passthrough();
