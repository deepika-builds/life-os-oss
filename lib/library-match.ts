// ── Food-library dedupe on write ────────────────────────────────────────────
//
// The `saveToLibrary` seam in app/api/nutrition/log/route.ts used to blind-
// create a new food_library row every time, so logging "dal" twice (or via
// two different clients/spellings) produced two rows for the same food. That
// poisons downstream suggestions and pattern detection, which key off the
// library.
//
// This module is pure (no I/O, no Notion/Supabase imports) so it's trivially
// unit-testable and reusable from both the API route and the one-shot
// `scripts/dedupe-food-library.ts` cleanup script. It is intentionally
// conservative: a false merge silently corrupts a user's nutrition data,
// while a missed merge only creates a duplicate row (annoying but harmless
// and fixable by the dedupe script). When in doubt, return null / no match.
//
// Accepted consequence of the fuzzy length floor (MIN_TOKEN_LENGTH_FOR_FUZZY
// below): short-name spelling variants like "dal"/"dhal" will NOT fuzzy-merge
// — at that length a one-edit "typo" can't be distinguished from a genuinely
// different food (tea/pea, ham/yam), so short tokens must match exactly. A
// missed merge only makes a duplicate; a false merge corrupts data.

import type { FoodItem } from "./types";

// Tokens shorter than this are left alone when stripping trailing plurals —
// short food words ("dal", "dosa", "poha") are more likely to collide with an
// unrelated word than to be a real plural.
const MIN_TOKEN_LENGTH_FOR_PLURAL_STRIP = 4;

// A token pair is eligible for the Levenshtein<=1 fuzzy comparison only when
// BOTH tokens are at least this long. Below this, one edit is too large a
// relative change to be a safe typo signal — short pantry names collide at
// distance 1 ("tea"/"pea", "ham"/"yam", "rice"/"ride", "corn"/"cork",
// "fig"/"fog"), and a false merge attaches logs to the WRONG foodItemId.
// Short tokens must match EXACTLY.
const MIN_TOKEN_LENGTH_FOR_FUZZY = 5;

/**
 * Normalize a food name for duplicate comparison:
 *   - lowercase + trim
 *   - strip parenthesized portions, e.g. "Dal (1 katori)" -> "Dal"
 *   - collapse internal whitespace
 *   - strip a trailing "es"/"s" from each token that is >= 4 chars, so
 *     "Rotis" -> "roti" but "Dosa" (no trailing s) and "Dal" (too short)
 *     are left untouched.
 */
export function normalizeFoodName(name: string): string {
  const withoutParens = name.replace(/\([^)]*\)/g, " ");
  const collapsed = withoutParens.toLowerCase().trim().replace(/\s+/g, " ");
  if (!collapsed) return "";

  const tokens = collapsed.split(" ").map((token) => singularize(token));
  return tokens.join(" ");
}

function singularize(token: string): string {
  if (token.length < MIN_TOKEN_LENGTH_FOR_PLURAL_STRIP) return token;
  if (token.endsWith("ss")) return token; // "class" etc — not a plural
  if (token.endsWith("es")) return token.slice(0, -2);
  if (token.endsWith("s")) return token.slice(0, -1);
  return token;
}

/**
 * Levenshtein edit distance (insert/delete/substitute), classic O(n*m) DP.
 * Used only for the conservative single-token fuzzy match below — inputs are
 * short food-name tokens, so the table is tiny.
 */
function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const rows = a.length + 1;
  const cols = b.length + 1;
  const dp: number[][] = Array.from({ length: rows }, () => new Array(cols).fill(0));

  for (let i = 0; i < rows; i++) dp[i][0] = i;
  for (let j = 0; j < cols; j++) dp[0][j] = j;

  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1, // deletion
        dp[i][j - 1] + 1, // insertion
        dp[i - 1][j - 1] + cost // substitution
      );
    }
  }
  return dp[rows - 1][cols - 1];
}

/**
 * True when `a` and `b` have the same token count and every corresponding
 * token pair either matches exactly or — only when BOTH tokens are >=
 * MIN_TOKEN_LENGTH_FOR_FUZZY chars — is within a single edit (Levenshtein
 * distance <= 1). Conservative on purpose: different token counts (e.g.
 * "dal" vs "dal makhani") never match, short tokens never fuzzy-match
 * ("tea"/"pea" are different foods, not typos), and any long token pair
 * further apart than one edit disqualifies the whole name.
 */
function isFuzzyMatch(a: string, b: string): boolean {
  if (a === "" || b === "") return false;
  const tokensA = a.split(" ");
  const tokensB = b.split(" ");
  if (tokensA.length !== tokensB.length) return false;

  return tokensA.every((token, i) => {
    const other = tokensB[i];
    if (token === other) return true;
    if (
      token.length < MIN_TOKEN_LENGTH_FOR_FUZZY ||
      other.length < MIN_TOKEN_LENGTH_FOR_FUZZY
    ) {
      return false;
    }
    return levenshtein(token, other) <= 1;
  });
}

/**
 * Find an existing library item that represents the same food as `name`.
 * Exact normalized match wins first; failing that, a conservative fuzzy
 * match (single-token-edit, same token count) is tried. Returns null — never
 * throws, never guesses — when nothing is confidently the same food.
 */
export function findLibraryMatch(name: string, library: FoodItem[]): FoodItem | null {
  const target = normalizeFoodName(name);
  if (!target || library.length === 0) return null;

  for (const item of library) {
    if (normalizeFoodName(item.name) === target) return item;
  }

  for (const item of library) {
    if (isFuzzyMatch(target, normalizeFoodName(item.name))) return item;
  }

  return null;
}

// ── Dedupe of existing library rows (scripts/dedupe-food-library.ts) ───────

/** Minimal shape the dedupe script needs — decoupled from FoodItem/Notion. */
export interface LibraryDuplicateItem {
  id: string;
  name: string;
  createdTime: string; // ISO timestamp
}

export interface DuplicateGroup {
  keep: LibraryDuplicateItem;
  archive: LibraryDuplicateItem[];
}

/**
 * Group `items` by exact normalized name (no fuzzy matching — this path
 * archives data, so it only acts on names that are confidently identical).
 * Within each group with more than one member, the earliest-created item is
 * kept and the rest are returned for archiving. Groups of size 1 (no
 * duplicate) are omitted from the result.
 */
export function groupDuplicates(items: LibraryDuplicateItem[]): DuplicateGroup[] {
  const byNormalizedName = new Map<string, LibraryDuplicateItem[]>();

  for (const item of items) {
    const key = normalizeFoodName(item.name);
    const bucket = byNormalizedName.get(key);
    if (bucket) bucket.push(item);
    else byNormalizedName.set(key, [item]);
  }

  const groups: DuplicateGroup[] = [];
  for (const bucket of byNormalizedName.values()) {
    if (bucket.length < 2) continue;
    const sorted = [...bucket].sort(
      (a, b) => Date.parse(a.createdTime) - Date.parse(b.createdTime)
    );
    const [keep, ...archive] = sorted;
    groups.push({ keep, archive });
  }

  return groups;
}
