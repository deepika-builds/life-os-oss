import { z } from "zod";

// POST /api/saved-meals — { name, items }. `name` is trimmed before the
// length check so " " or "  Usual breakfast  " validate against the trimmed
// value (min 1 / max 60), matching what actually gets stored (Notion's title
// / Supabase's `name` column hold the trimmed string, not the raw input).
//
// `items` mirrors the AnalyzedFood[] snapshot comboFromLogs produces, but
// deliberately lenient: only `name` and `nutrients.calories` are required
// (the two fields the route/UI actually depend on — display name and the
// kcal sum shown in the COMBOS list). Everything else passes through
// untouched so the frozen snapshot's other AnalyzedFood fields (quantity,
// servingSize, confidence, source, …) round-trip without the schema having
// to duplicate that shape.
const savedMealItemSchema = z
  .object({
    name: z.string().min(1),
    nutrients: z.object({ calories: z.number() }).passthrough(),
  })
  .passthrough();

export const createSavedMealSchema = z.object({
  name: z
    .string()
    .transform((s) => s.trim())
    .pipe(z.string().min(1).max(60)),
  items: z.array(savedMealItemSchema).min(1).max(20),
});
