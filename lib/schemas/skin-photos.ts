import { z } from "zod";

// POST /api/skin-photos — { date?, image, mimeType }. `date` is a bare
// optional string here (no regex) — the route resolves the default-to-today
// value and runs it through `isValidDateString` (lib/date.ts), which already
// subsumes both "is this even YYYY-MM-DD-shaped" and "is this a real
// calendar date" (rejects rollover strings like "2026-02-30") in one round
// -trip check, so there's no separate schema-level date shape to duplicate.
// `image` is the base64 payload (no length bound here — the route enforces
// the 5MB DECODED-size cap separately, since that math needs the raw string
// length, not a schema-level truncation). `mimeType` is checked against the
// shared image allowlist (lib/schemas/nutrition.ts's imageMimeTypeSchema) by
// the route, not here, so the mime-whitelist 400 stays distinguishable in
// tests from the generic "Invalid request body" 400 for a missing field —
// same two-step split as analyze-image's route.
export const skinPhotoPostSchema = z
  .object({
    date: z.string().optional(),
    image: z.string().min(1),
    mimeType: z.string().min(1),
  })
  .passthrough();
