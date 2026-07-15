export function formatCount(n: number): string {
  return Math.round(n).toLocaleString("en-IN");
}

/**
 * Initials for the Profile avatar — first letter of the name, or the first
 * letters of the first two words when the name is multi-word ("Ada Lovelace" →
 * "AL"). Returns null when there's no usable name so callers fall back to a
 * neutral person glyph.
 */
export function initials(name?: string | null): string | null {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;
  if (words.length === 1) return words[0]!.charAt(0).toUpperCase();
  return (words[0]!.charAt(0) + words[1]!.charAt(0)).toUpperCase();
}
