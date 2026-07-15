// ── Optimistic meal-row overlay ─────────────────────────────────────────────
//
// Pure reducer for the instant-feel logging flow: `logItems` (log-sheet.tsx)
// dispatches `meal-logging` synchronously — before the POST even starts — so
// the Today list can render a dimmed temp row the instant the user taps.
// `meal-log-settled` follows once the POST resolves. Neither event is gated
// on the day-summary hook's fetch-generation guard: they're synchronous
// truths about what the user just did, not fetch responses that can be
// superseded.
//
// Lifecycle of one logged item:
//   applyLogging   → temp row appears (id = tempId, pending: true)
//   applySettled   → ok:true  swap tempId → real logId (still pending: true —
//                              the row solidifies visually once the next
//                              revalidate's server list actually contains it)
//                    ok:false drop the row (rollback)
//                    ok:"queued" (Task 3 / offline) leave as-is
//   pruneAgainstServer → called after every successful day-summary fetch;
//                         once a row's current id shows up server-side, the
//                         overlay copy is dropped so the server row (now
//                         non-pending) takes over — no flicker, no duplicate.

import type { DailyNutritionLog, NutrientValues } from "./types";

export interface OverlayRow extends DailyNutritionLog {
  pending: true;
}

export interface OverlayState {
  rows: OverlayRow[];
}

export const emptyOverlay: OverlayState = { rows: [] };

export interface MealLoggingDetail {
  tempIds: string[];
  date: string;
  mealType: DailyNutritionLog["mealType"];
  items: { name: string; nutrients: NutrientValues }[];
}

export interface MealSettledDetail {
  /** Overlay row ids to settle. Usually the temp UUIDs from `meal-logging`,
   *  but after an ok:true swap these can be REAL logIds too — e.g. undoLog
   *  dispatches ok:false with the deleted logIds to drop the swapped rows. */
  tempIds: string[];
  ok: boolean | "queued";
  logIds?: string[];
}

/** Append one pending row per tempId (positional with `items`). */
export function applyLogging(st: OverlayState, d: MealLoggingDetail): OverlayState {
  const newRows: OverlayRow[] = d.tempIds.map((tempId, i) => {
    const item = d.items[i];
    return {
      id: tempId,
      date: d.date,
      mealType: d.mealType,
      inputMethod: "Quick Log",
      nutrients: item.nutrients,
      name: item.name,
      pending: true,
    };
  });
  return { rows: [...st.rows, ...newRows] };
}

/**
 * ok:true    → swap tempId → logId (positional with tempIds); rows stay.
 * ok:false   → drop exactly the rows matching the given tempIds (rollback).
 * ok:"queued" → no-op; the row stays a pending temp row (Task 3).
 */
export function applySettled(st: OverlayState, d: MealSettledDetail): OverlayState {
  if (d.ok === "queued") return st;
  if (d.ok === false) {
    const drop = new Set(d.tempIds);
    return { rows: st.rows.filter((r) => !drop.has(r.id)) };
  }
  const logIds = d.logIds ?? [];
  return {
    rows: st.rows.flatMap((r) => {
      const idx = d.tempIds.indexOf(r.id);
      if (idx === -1) return [r];
      const newId = logIds[idx];
      // Positional pairing is the contract; a settle without a logId for this
      // index means the server response can't be trusted for the row — drop it
      // rather than leave a permanently-pending temp row.
      return newId ? [{ ...r, id: newId }] : [];
    }),
  };
}

/** Drop overlay rows whose (current) id already exists in the server list. */
export function pruneAgainstServer(
  st: OverlayState,
  serverLogs: DailyNutritionLog[]
): OverlayState {
  const serverIds = new Set(serverLogs.map((l) => l.id));
  return { rows: st.rows.filter((r) => !serverIds.has(r.id)) };
}

/** Server rows for the day, followed by any still-pending overlay rows for it. */
export function mergedLogs(
  serverLogs: DailyNutritionLog[],
  st: OverlayState,
  date: string
): DailyNutritionLog[] {
  const overlayForDate = st.rows.filter((r) => r.date === date);
  return [...serverLogs, ...overlayForDate];
}

// ── Optimistic removal (meal-removed event) ─────────────────────────────────
// A deleted row must vanish from `logs` (and group totals) immediately, not
// after the ~1-2s revalidate. The hook keeps a Map of removed logId → date;
// these helpers keep it immutable-updated and bounded. The date scopes the
// prune: only a load FOR the removal's own date can confirm the id gone —
// a date-B response not containing a date-A id is no evidence about A.

/** New map with `logId → date` added; never mutates the input. */
export function applyRemoval(
  removed: Map<string, string>,
  logId: string,
  date: string
): Map<string, string> {
  const next = new Map(removed);
  next.set(logId, date);
  return next;
}

/**
 * Prune against server truth for the date this load was FOR: an id is dropped
 * only when its removal date matches `loadedDate` AND the server no longer
 * returns it (confirmed gone). Ids for other dates, and ids the server still
 * returns (archive lag — keep hiding them), are kept. Returns the input map
 * unchanged (same instance) when nothing was dropped, so memo'd consumers
 * don't re-render.
 */
export function pruneRemoved(
  removed: Map<string, string>,
  loadedDate: string,
  serverLogs: DailyNutritionLog[]
): Map<string, string> {
  if (removed.size === 0) return removed;
  const serverIds = new Set(serverLogs.map((l) => l.id));
  const kept = [...removed].filter(
    ([id, date]) => date !== loadedDate || serverIds.has(id)
  );
  if (kept.length === removed.size) return removed;
  return new Map(kept);
}
