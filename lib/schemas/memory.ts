import { z } from "zod";

// POST /api/memory — store a meal memory. description is required by the route;
// nutrients is an optional loose numeric map.
export const memoryPostSchema = z
  .object({
    description: z.string().optional(),
    nutrients: z.record(z.string(), z.number()).optional(),
  })
  .passthrough();
