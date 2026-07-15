// ── Notion rich_text chunking ────────────────────────────────────────────
// A single Notion rich_text segment's `text.content` is capped at 2000
// characters by the API. JSON-in-rich_text payloads exceed that (saved
// meals' combo item snapshot, cycle's per-day symptom log), so writes split
// the JSON string into ≤2000-char pieces and store each as its own
// rich_text segment within the same property; reads concatenate every
// segment's `plain_text` back together (each caller's own `getText` already
// does this — it joins the whole `rich_text` array, however many segments
// it has).
//
// Extracted to its own module rather than living under `lib/saved-meals.ts`
// (which first needed it) because it is generic Notion-encoding plumbing,
// not a saved-meals concern — `lib/cycle.ts` needing the same chunking for
// its "Symptom Log" column would otherwise have to reach into an unrelated,
// optional feature module (saved meals has its own DB_ID / "not configured"
// semantics that have nothing to do with cycle tracking) just to borrow a
// pure string helper. Both modules import it from here; `lib/saved-meals.ts`
// re-exports it so existing `@/lib/saved-meals` imports keep working.

const RICH_TEXT_SEGMENT_LIMIT = 2000;

/**
 * Split a string into ≤2000-char pieces for Notion rich_text segments. Pure —
 * exported for unit testing. Returns `[]` for an empty string (no segments
 * needed to represent nothing) rather than a single empty segment.
 */
export function splitForRichText(s: string): string[] {
  if (s.length === 0) return [];
  const chunks: string[] = [];
  for (let i = 0; i < s.length; i += RICH_TEXT_SEGMENT_LIMIT) {
    chunks.push(s.slice(i, i + RICH_TEXT_SEGMENT_LIMIT));
  }
  return chunks;
}
