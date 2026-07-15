/**
 * Classifies a food-search query: a NAME LOOKUP ("masala dosa") vs a DESCRIBED
 * MEAL ("2 idli with sambar and a coffee"). Described meals should surface the
 * AI-estimate action above fuzzy library matches — the user has already told
 * us they're not picking from a list. Word-boundary matching keeps "sandwich"
 * from tripping on "and".
 */
export function looksMultiItem(query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return false;
  if (/\d/.test(q)) return true; // "2 idli", "idli x3"
  if (/(,|\band\b|\bwith\b|\bplus\b|&)/.test(q)) return true;
  return q.split(/\s+/).length >= 4;
}
