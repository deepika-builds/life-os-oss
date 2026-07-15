/**
 * Joins class strings; no Tailwind conflict resolution (not tailwind-merge) —
 * don't pass utilities that conflict with a component's base classes.
 */
export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}
