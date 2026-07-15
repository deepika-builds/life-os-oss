// ── In-memory SWR-style cache for day summaries ─────────────────────────────
//
// Pure module-level store (no React) keyed by `yyyy-mm-dd` date string, so
// revisiting a date the user already viewed this session renders instantly
// while a background revalidate runs. Capped at 14 entries (roughly two
// weeks of swiping) — oldest `fetchedAt` is evicted on overflow.

import type { DaySummary } from "./day-summary";

export interface DayCacheEntry {
  summary: DaySummary;
  fetchedAt: number;
}

const MAX_ENTRIES = 14;

let store = new Map<string, DayCacheEntry>();

export function dayCacheGet(date: string): DayCacheEntry | undefined {
  return store.get(date);
}

export function dayCacheSet(date: string, summary: DaySummary, now: number = Date.now()): void {
  store.set(date, { summary, fetchedAt: now });
  if (store.size > MAX_ENTRIES) {
    let oldestDate: string | undefined;
    let oldestAt = Infinity;
    for (const [d, entry] of store) {
      if (entry.fetchedAt < oldestAt) {
        oldestAt = entry.fetchedAt;
        oldestDate = d;
      }
    }
    if (oldestDate !== undefined) store.delete(oldestDate);
  }
}

/** No-op if `date` isn't cached — callers can patch optimistically without checking first. */
export function dayCachePatch(date: string, fn: (s: DaySummary) => DaySummary): void {
  const entry = store.get(date);
  if (!entry) return;
  store.set(date, { summary: fn(entry.summary), fetchedAt: entry.fetchedAt });
}

/** Test-only: reset the store between specs. */
export function dayCacheClear(): void {
  store = new Map();
}
