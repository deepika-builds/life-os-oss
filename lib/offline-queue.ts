// ── Offline write queue ──────────────────────────────────────────────────
//
// When a POST/DELETE fetch THROWS (network down / airplane mode — as opposed
// to a non-ok response, which means the server was reachable and rejected
// the request), the caller enqueues the write here instead of rolling back
// the optimistic UI. The queue survives reloads (localStorage) and replays
// FIFO once connectivity returns (see AppShell's replay triggers).
//
// Storage and fetch are both injectable so this module is testable with a
// fake `Storage` and a stubbed fetcher — no jsdom/DOM globals required.

import type { NutrientValues } from "./types";

export interface QueuedWrite {
  id: string; // uuid
  method: "POST" | "DELETE";
  url: string; // e.g. "/api/nutrition/log" or "/api/nutrition/log/<id>"
  body?: unknown; // LogMealRequest for POSTs
  meta: {
    date: string;
    mealType?: string;
    items?: { name: string; nutrients: NutrientValues }[];
    /** Optimistic overlay row ids for a queued POST — surfaced by replay as
     *  `replayedTempIds` so the day-summary hook can drop those overlay rows
     *  once the post-replay revalidate delivers the real server rows. Without
     *  this identity a live-session offline log would render twice forever
     *  after replay: the revalidate brings a server id that
     *  `pruneAgainstServer` can never match to the tempId ghost. */
    tempIds?: string[];
  };
  queuedAt: number;
}

const STORAGE_KEY = "lifeos-offline-queue";

function defaultStorage(): Storage | undefined {
  try {
    return typeof window !== "undefined" ? window.localStorage : undefined;
  } catch {
    return undefined;
  }
}

/** All storage access is best-effort — localStorage can be blocked (private
 *  browsing, quota, disabled cookies) and must never crash a logging flow. */
function readQueue(storage: Storage | undefined): QueuedWrite[] {
  const s = storage ?? defaultStorage();
  if (!s) return [];
  try {
    const raw = s.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as QueuedWrite[]) : [];
  } catch {
    return [];
  }
}

function writeQueue(queue: QueuedWrite[], storage: Storage | undefined): void {
  const s = storage ?? defaultStorage();
  if (!s) return;
  try {
    s.setItem(STORAGE_KEY, JSON.stringify(queue));
  } catch {
    // Storage blocked/full — nothing more we can do; the queue entry is lost
    // for THIS write, but callers already gave the user optimistic credit.
  }
}

function notifyChanged(): void {
  try {
    if (typeof window !== "undefined") window.dispatchEvent(new Event("offline-queue-changed"));
  } catch {
    // no-op — non-browser environment
  }
}

/** Enqueue a write for later replay. Never throws. */
export function enqueueWrite(
  w: Omit<QueuedWrite, "id" | "queuedAt">,
  now: number = Date.now(),
  storage?: Storage
): QueuedWrite {
  const entry: QueuedWrite = { ...w, id: crypto.randomUUID(), queuedAt: now };
  const queue = readQueue(storage);
  queue.push(entry);
  writeQueue(queue, storage);
  notifyChanged();
  return entry;
}

/** Queued writes, optionally filtered to one date. FIFO order (queue order). */
export function listQueued(date?: string, storage?: Storage): QueuedWrite[] {
  const queue = readQueue(storage);
  return date ? queue.filter((q) => q.meta.date === date) : queue;
}

// Module-level in-flight guard: two overlapping replay triggers (e.g. the
// mount effect and an 'online' event firing in the same tick) must not race
// each other's fetches.
let replayInFlight = false;

/**
 * Replay queued writes FIFO, one at a time:
 *   - 2xx            → remove, count `replayed`
 *   - thrown fetch    → STOP immediately, leave this entry + the rest queued
 *   - 4xx/5xx         → remove, count `dropped` (server rejected it — retrying
 *                       forever would loop; the write is abandoned)
 */
export async function replayQueue(
  fetcher: typeof fetch = fetch,
  storage?: Storage
): Promise<{
  replayed: number;
  dropped: number;
  remaining: number;
  replayedTempIds: string[];
  /** tempIds of 4xx/5xx-DROPPED POST entries — the server rejected the write,
   *  so their optimistic rows must roll back immediately (there is no server
   *  truth to wait for, unlike `replayedTempIds`). */
  droppedTempIds: string[];
}> {
  if (replayInFlight) {
    return {
      replayed: 0,
      dropped: 0,
      remaining: readQueue(storage).length,
      replayedTempIds: [],
      droppedTempIds: [],
    };
  }
  replayInFlight = true;
  try {
    // Work-list snapshot — drives iteration ORDER only. It must never be
    // written back to storage: a write enqueued while a fetch below is in
    // flight lands directly in storage (via `enqueueWrite`), and a snapshot
    // write here would silently erase it. Each processed entry is instead
    // removed from a freshly re-read copy of storage, by id.
    let queue = readQueue(storage);
    let replayed = 0;
    let dropped = 0;
    const replayedTempIds: string[] = [];
    const droppedTempIds: string[] = [];
    while (queue.length > 0) {
      const entry = queue[0];
      queue = queue.slice(1);
      let res: Response;
      try {
        res = await fetcher(entry.url, {
          method: entry.method,
          headers: entry.body !== undefined ? { "Content-Type": "application/json" } : undefined,
          body: entry.body !== undefined ? JSON.stringify(entry.body) : undefined,
        });
      } catch {
        break; // network still down — stop, leave entry (and the rest) queued
      }
      // Re-read storage fresh (not the local `queue` snapshot) so a write
      // enqueued mid-flight — e.g. the user logs something while this fetch
      // was pending — survives. Remove exactly the entry we just processed.
      writeQueue(
        readQueue(storage).filter((q) => q.id !== entry.id),
        storage
      );
      if (res.ok) replayed++;
      else dropped++;
      if (entry.method === "POST" && entry.meta.tempIds) {
        (res.ok ? replayedTempIds : droppedTempIds).push(...entry.meta.tempIds);
      }
    }
    const remaining = readQueue(storage).length;
    if (replayed > 0 || dropped > 0) notifyChanged();
    return { replayed, dropped, remaining, replayedTempIds, droppedTempIds };
  } finally {
    replayInFlight = false;
  }
}
