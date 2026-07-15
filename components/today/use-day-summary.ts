"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useToast } from "@/components/ui/toast";
import { dayCacheGet, dayCacheSet } from "@/lib/day-cache";
import type { DaySummary } from "@/lib/day-summary";
import {
  emptyOverlay,
  applyLogging,
  applySettled,
  pruneAgainstServer,
  mergedLogs,
  applyRemoval,
  pruneRemoved,
  type OverlayState,
  type MealLoggingDetail,
  type MealSettledDetail,
} from "@/lib/log-overlay";
import { listQueued } from "@/lib/offline-queue";
import type { DailyNutritionLog } from "@/lib/types";

/**
 * SWR-style day-summary fetch: cached dates render instantly (`loading:
 * false`) while a background revalidate refreshes them; uncached dates show
 * a skeleton until the first fetch resolves. Absorbs everything the old
 * `app/page.tsx` fetch effect did — the `cancelled` guard becomes a request
 * generation counter so a response resolving late (A→B→A swipes, or after
 * unmount) can't clobber state, the cache, or fire a toast.
 */
export function useDaySummary(date: string): {
  summary: DaySummary | null;
  loading: boolean;
  error: boolean;
  refetch: () => void;
  revalidate: () => void;
  /** Server logs merged with any still-pending optimistic rows for `date`. */
  logs: DailyNutritionLog[];
  /** ids (temp or swapped-to-real) of rows still awaiting settle/revalidate. */
  pendingIds: Set<string>;
} {
  const { show } = useToast();
  const cached = dayCacheGet(date);

  const [summary, setSummary] = useState<DaySummary | null>(cached?.summary ?? null);
  const [loading, setLoading] = useState(!cached);
  const [error, setError] = useState(false);
  // Optimistic overlay rows from the `meal-logging`/`meal-log-settled` events
  // dispatched by log-sheet.tsx. These are SEPARATE from the genRef fetch
  // guard below — they're synchronous truths about what the user just did,
  // not fetch responses that can be superseded.
  const [overlay, setOverlay] = useState<OverlayState>(emptyOverlay);
  // logId → date of rows just DELETEd via meal-item-row.tsx's `meal-removed`
  // event — filtered out of `logs` immediately so the group header/total
  // re-count without waiting on the ~1-2s revalidate. Pruned against server
  // truth on each successful load (see `load`'s success handler below): kept
  // while the server still returns the id (Notion archive lag), dropped once
  // a load FOR the removal's own date confirms it gone (bounded memory). The
  // date scope matters: delete on A, swipe to B before A's revalidate — B's
  // response not containing the A-id must not prune it, or the row flashes
  // back on A until the next revalidate.
  const [removedIds, setRemovedIds] = useState<Map<string, string>>(new Map());
  // Rows recovered from the offline queue — covers a reload while offline,
  // when `overlay` above (in-memory, session-only) has already been lost but
  // `lib/offline-queue`'s localStorage entries survive. Kept as a SEPARATE
  // slice, seeded only from entries that existed at mount/date-change (see
  // `seededQueueIdsRef` below) so a write queued live during THIS session
  // isn't double-rendered — it already has a temp row from the `meal-logging`
  // event above, and `applySettled`'s `ok:"queued"` branch is a no-op that
  // leaves it there.
  const [queuedOverlay, setQueuedOverlay] = useState<OverlayState>(emptyOverlay);
  const seededQueueIdsRef = useRef<Set<string>>(new Set());
  // Deferred-drop set for replayed offline writes. When the queue replays a
  // POST, its optimistic rows (session tempIds via `meal-log-replayed`, or
  // reload-recovered `queue:*` rows via the recompute below) are NOT dropped
  // immediately — that would blank the meal for one network round-trip until
  // the post-replay revalidate lands. They're parked here and dropped on the
  // next SUCCESSFUL load, in the same render that delivers the real server
  // rows: an atomic swap, no vanish-reappear flicker, and no permanent
  // duplicate (pruneAgainstServer can never match a tempId to a server id).
  const pendingDropRef = useRef<Set<string>>(new Set());
  // Latest `overlay` snapshot, readable from the queue-seeding effect below
  // without adding `overlay` to that effect's deps (which only wants to
  // re-run on date change, not on every overlay update).
  const overlayRef = useRef<OverlayState>(emptyOverlay);
  useEffect(() => {
    overlayRef.current = overlay;
  }, [overlay]);

  const dateRef = useRef(date);
  const errorShownRef = useRef(false);
  // Request generation: each load() takes the next number, and only the
  // NEWEST request may write anything after its awaits — React state, the
  // day-cache, or the error toast. A bare date comparison is not enough
  // (A→B→A: a late response for the FIRST A-request would match the date
  // again); the counter is instance-keyed, so superseded requests always lose.
  const genRef = useRef(0);

  const load = useCallback(
    (targetDate: string, opts: { silent: boolean }) => {
      const gen = ++genRef.current;
      if (!opts.silent) {
        setError(false);
        // Only show a skeleton if nothing cached for this date.
        setLoading(!dayCacheGet(targetDate));
      }
      const hour = new Date().getHours();
      fetch(`/api/day-summary?date=${targetDate}&hour=${hour}`)
        .then((r) => {
          if (!r.ok) throw new Error("summary failed");
          return r.json() as Promise<DaySummary>;
        })
        .then((sum) => {
          if (gen !== genRef.current) return; // superseded or unmounted — drop
          dayCacheSet(targetDate, sum);
          setSummary(sum);
          setError(false);
          errorShownRef.current = false;
          // Once a row's (current) id shows up in the server logs, drop the
          // overlay copy — the server row takes over, no flicker/duplicate.
          // Server truth also settles the deferred-drop set: rows whose queued
          // write replayed are removed NOW, in the same render as the real
          // rows arriving. Capture + clear before the setState calls — the
          // updaters run later, after this handler, and must see the snapshot.
          const drop = pendingDropRef.current;
          pendingDropRef.current = new Set();
          setOverlay((prev) => {
            const pruned = pruneAgainstServer(prev, sum.logs);
            return drop.size ? { rows: pruned.rows.filter((r) => !drop.has(r.id)) } : pruned;
          });
          if (drop.size) {
            setQueuedOverlay((prev) => ({ rows: prev.rows.filter((r) => !drop.has(r.id)) }));
          }
          // Task 3: prune removedIds against server truth, scoped to the date
          // this load was FOR (`targetDate`, not dateRef.current — the user
          // may have swiped on): only a matching-date load can confirm an id
          // gone. Same-instance return when nothing changed keeps this a
          // no-op render.
          setRemovedIds((prev) => pruneRemoved(prev, targetDate, sum.logs));
        })
        .catch(() => {
          if (gen !== genRef.current) return; // superseded or unmounted — drop
          setError(true);
          if (!errorShownRef.current) {
            errorShownRef.current = true;
            show({
              title: "Couldn't load your day",
              sub: "Check your connection and databases",
              durationMs: 5000,
              variant: "error",
            });
          }
        })
        .finally(() => {
          if (gen !== genRef.current) return;
          setLoading(false);
        });
    },
    [show]
  );

  // Unmount guard: bump the generation so every in-flight request becomes
  // stale — a fetch rejecting after the user navigates away must not fire
  // setState or the root-mounted error toast on whatever screen is up now.
  // (The exhaustive-deps warning is for DOM-node refs snapshotted in cleanup;
  // here mutating the LATEST counter is exactly the point.)
  useEffect(() => {
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps
      genRef.current++;
    };
  }, []);

  // Date changed: sync the current-date ref, hydrate from cache (instant if
  // present), and always kick a revalidate (background if cached).
  useEffect(() => {
    dateRef.current = date;
    const entry = dayCacheGet(date);
    // Legit external-sync: syncing local state to the new `date` prop before
    // the async revalidate — not render-derivable.
    setSummary(entry?.summary ?? null);
    setLoading(!entry);
    setError(false);
    load(date, { silent: !!entry });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date]);

  // Refetch when a meal is logged/edited (voice, photo review, undo) —
  // silent so the list updates without a skeleton flash.
  useEffect(() => {
    const onMealLogged = () => load(dateRef.current, { silent: true });
    window.addEventListener("meal-logged", onMealLogged);
    return () => window.removeEventListener("meal-logged", onMealLogged);
  }, [load]);

  // Optimistic overlay events from log-sheet.tsx's `logItems`: `meal-logging`
  // fires synchronously before the POST (temp rows appear instantly, dimmed);
  // `meal-log-settled` follows once the POST resolves. These are NOT gated on
  // genRef — they're truths about user action, not fetch responses. On a
  // successful settle we also kick a silent revalidate so cards/day-close
  // (which read from `summary`, not the overlay) sync once the server agrees.
  useEffect(() => {
    const onLogging = (e: Event) => {
      const detail = (e as CustomEvent<MealLoggingDetail>).detail;
      setOverlay((prev) => applyLogging(prev, detail));
    };
    const onSettled = (e: Event) => {
      const detail = (e as CustomEvent<MealSettledDetail>).detail;
      setOverlay((prev) => applySettled(prev, detail));
      if (detail.ok === true) load(dateRef.current, { silent: true });
    };
    // `meal-log-replayed` (AppShell, after a successful queue replay): mark
    // the replayed writes' optimistic rows for the deferred drop — the
    // `meal-logged` dispatch that follows kicks the revalidate whose success
    // handler performs it. No setState here by design (no flicker).
    const onReplayed = (e: Event) => {
      const { tempIds } = (e as CustomEvent<{ tempIds: string[] }>).detail;
      for (const id of tempIds) pendingDropRef.current.add(id);
    };
    // `meal-removed` (meal-item-row.tsx, after a successful DELETE): hide the
    // row from `logs` immediately (Task 3). Not gen-gated — a user-confirmed
    // delete is a synchronous truth, not a fetch response to be superseded.
    const onRemoved = (e: Event) => {
      const { logId, date } = (e as CustomEvent<{ logId: string; date: string }>).detail;
      setRemovedIds((prev) => applyRemoval(prev, logId, date));
    };
    window.addEventListener("meal-logging", onLogging);
    window.addEventListener("meal-log-settled", onSettled);
    window.addEventListener("meal-log-replayed", onReplayed);
    window.addEventListener("meal-removed", onRemoved);
    return () => {
      window.removeEventListener("meal-logging", onLogging);
      window.removeEventListener("meal-log-settled", onSettled);
      window.removeEventListener("meal-log-replayed", onReplayed);
      window.removeEventListener("meal-removed", onRemoved);
    };
  }, [load]);

  // Seed pending rows from whatever's already in the offline queue for this
  // date — the mount/date-change snapshot (`seededQueueIdsRef`) is captured
  // once and never grows, so writes queued live during this session (already
  // shown via `overlay`) don't get a second, duplicate row here. Re-reads on
  // `offline-queue-changed` (dispatched by enqueue + replay) so a replay that
  // drains the queue clears these rows again without waiting on a revalidate.
  useEffect(() => {
    const recompute = () => {
      const all = listQueued();
      // "Vanished" is judged against the FULL queue, not the date-filtered
      // slice: an entry for another date is still queued, not replayed, and
      // must not be marked for the deferred drop just because the user swiped
      // to a different day.
      const inQueue = new Set(all.map((q) => q.id));
      // A queue entry whose tempIds are still sitting in `overlay` is a
      // LIVE-SESSION row, already rendered there — seeding a `queue:<id>`
      // copy here would duplicate it. This matters across date swipes: the
      // mount/date-change `seededQueueIdsRef` snapshot is per-effect-run, so
      // logging offline on date A then swiping A→B→A while still offline
      // re-runs this effect for A and would otherwise re-seed rows for
      // entries whose live-session overlay rows never got cleared (overlay
      // isn't pruned on date change, only once server truth or a replay
      // settles it).
      const overlayIds = new Set(overlayRef.current.rows.map((r) => r.id));
      const queued = all.filter(
        (q) =>
          q.meta.date === date &&
          q.method === "POST" &&
          seededQueueIdsRef.current.has(q.id) &&
          q.meta.items?.length &&
          !q.meta.tempIds?.some((id) => overlayIds.has(id))
      );
      let fresh = emptyOverlay;
      for (const q of queued) {
        fresh = applyLogging(fresh, {
          tempIds: q.meta.items!.map((_, i) => `queue:${q.id}:${i}`),
          date: q.meta.date,
          mealType: (q.meta.mealType as DailyNutritionLog["mealType"]) ?? "Snack",
          items: q.meta.items!,
        });
      }
      setQueuedOverlay((prev) => {
        // A seeded entry that vanished from the queue was replayed (or dropped
        // by the server). Don't remove its rows yet — that would blank the
        // meal for one network round-trip until the post-replay revalidate
        // lands. Keep them rendered and mark them for the deferred drop on the
        // next successful load. (Row ids are `queue:<entryId>:<i>`; Set.add is
        // idempotent, so StrictMode double-invoking this updater is harmless.)
        const kept = prev.rows.filter((r) => {
          const entryId = r.id.split(":")[1];
          return !!entryId && !inQueue.has(entryId);
        });
        for (const r of kept) pendingDropRef.current.add(r.id);
        return { rows: [...fresh.rows, ...kept] };
      });
    };
    seededQueueIdsRef.current = new Set(
      listQueued(date)
        .filter((q) => q.method === "POST")
        .map((q) => q.id)
    );
    recompute();
    window.addEventListener("offline-queue-changed", recompute);
    return () => window.removeEventListener("offline-queue-changed", recompute);
  }, [date]);

  const refetch = useCallback(() => load(dateRef.current, { silent: false }), [load]);
  const revalidate = useCallback(() => load(dateRef.current, { silent: true }), [load]);

  const combinedOverlay = useMemo(
    () => ({ rows: [...overlay.rows, ...queuedOverlay.rows] }),
    [overlay, queuedOverlay]
  );
  const logs = useMemo(
    () =>
      mergedLogs(summary?.logs ?? [], combinedOverlay, date).filter(
        (l) => !removedIds.has(l.id)
      ),
    [summary, combinedOverlay, date, removedIds]
  );
  const pendingIds = useMemo(
    () => new Set(combinedOverlay.rows.filter((r) => r.date === date).map((r) => r.id)),
    [combinedOverlay, date]
  );

  return { summary, loading, error, refetch, revalidate, logs, pendingIds };
}
