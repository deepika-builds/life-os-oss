"use client";

import { useCallback } from "react";
import { useToast } from "@/components/ui/toast";
import { haptic } from "@/lib/motion";
import { enqueueWrite } from "@/lib/offline-queue";
import { buildLogRequest, resolveMealType, undoSummary } from "@/lib/log-flow";
import type { AnalyzedFood, LogMealRequest } from "@/lib/types";
import type { MealType } from "@/lib/meal-time";

export interface InstantLogContext {
  date: string;
  mealType: MealType;
  method: LogMealRequest["inputMethod"];
  stapleId?: string;
  /** Log captured: server-confirmed OR queued offline. Dock counters hook in here. */
  onCaptured?: (d: { count: number; kcal: number; stapleId?: string }) => void;
  /** Undo confirmed (no server rejection). Dock counters roll back here. */
  onUndone?: (d: { count: number; kcal: number; stapleId?: string }) => void;
}

/**
 * Shared instant-log write path: optimistic overlay events, the offline queue,
 * the 5s undo toast, and dock-counter callbacks. Extracted verbatim from
 * `components/log-sheet.tsx` so the ＋ sheet and the voice-confirm flow can share
 * one logging loop. Behaviour is unchanged — see the event contracts pinned by
 * `__tests__/lib/log-overlay.test.ts` and `__tests__/lib/offline-queue.test.ts`.
 */
export function useInstantLog(): {
  logItems: (
    items: AnalyzedFood[],
    saveFlags: boolean[],
    ctx: InstantLogContext,
    overrides?: { mealType?: MealType }
  ) => Promise<boolean>;
} {
  const { show } = useToast();

  const undoLog = useCallback(
    async (
      ctx: InstantLogContext,
      logIds: string[],
      count: number,
      kcal: number,
      stapleId?: string
    ) => {
      haptic();
      let anyFailed = false;
      let anySucceeded = false;
      let anyQueued = false;
      const succeededIds: string[] = [];
      // allSettled (not all+catch) so a THROWN fetch — network down — can be
      // told apart per-id from a non-ok response — server saw it, reject it
      // for real. A throw enqueues that one DELETE for later replay instead
      // of treating the whole undo as failed.
      const results = await Promise.allSettled(
        logIds.map((id) => fetch(`/api/nutrition/log/${id}`, { method: "DELETE" }))
      );
      results.forEach((result, i) => {
        const id = logIds[i];
        if (result.status === "rejected") {
          anyQueued = true;
          enqueueWrite({ method: "DELETE", url: `/api/nutrition/log/${id}`, meta: { date: ctx.date } });
          return;
        }
        if (result.value.ok) {
          anySucceeded = true;
          succeededIds.push(id);
        } else {
          anyFailed = true;
        }
      });
      if (anyQueued) {
        show({ title: "Offline — saved, will sync", durationMs: 4000 });
      }
      if (anyFailed) {
        show({ title: "Couldn't undo — check your log", durationMs: 4000, variant: "error" });
      }
      // If at least one delete succeeded, refetch so the UI reflects truth.
      if (anySucceeded) {
        // Also drop any optimistic overlay rows still carrying these ids: the
        // ok:true settle swapped tempIds → real logIds, and pruneAgainstServer
        // only removes rows the server list CONTAINS — after a delete the
        // server list excludes them, so without this the overlay copy would
        // ghost forever (dimmed, inert, inflating totals). `tempIds` here
        // carries the real logIds because the field means "overlay row ids to
        // drop", whatever they currently are. Rows still queued or that failed
        // reappear via the revalidate below (server still has them), so this
        // only drops the ones actually confirmed gone.
        window.dispatchEvent(
          new CustomEvent("meal-log-settled", { detail: { tempIds: succeededIds, ok: false } })
        );
        window.dispatchEvent(new Event("meal-logged"));
      }
      // Dock counters DO update for queued deletes too — the delete is
      // captured and will land once the queue replays; only a confirmed
      // server rejection (anyFailed) keeps the count as-is.
      if (!anyFailed) {
        ctx.onUndone?.({ count, kcal, stapleId });
      }
    },
    [show]
  );

  /**
   * Shared instant-log mechanics: dispatch `meal-logging` (temp rows appear
   * instantly, dimmed) → POST → haptic → undo toast → `meal-log-settled` →
   * dock tick. Settling (not this bare dispatch) is what tells the day-summary
   * hook to revalidate — see `meal-log-settled` handling in use-day-summary.ts.
   */
  const logItems = useCallback(
    async (
      items: AnalyzedFood[],
      flags: boolean[],
      ctx: InstantLogContext,
      overrides?: { mealType?: MealType }
    ): Promise<boolean> => {
      // A per-call override (LOG AGAIN copying a group's own meal type) must
      // win over the sheet's currently-selected chip everywhere ctx.mealType
      // would otherwise flow — see resolveMealType's doc comment.
      const mealType = resolveMealType(ctx.mealType, overrides);
      const tempIds = items.map(() => crypto.randomUUID());
      window.dispatchEvent(
        new CustomEvent("meal-logging", {
          detail: {
            tempIds,
            date: ctx.date,
            mealType,
            items: items.map((i) => ({ name: i.name, nutrients: i.nutrients })),
          },
        })
      );
      const body = buildLogRequest(ctx.date, mealType, ctx.method, items, flags);
      // Wrap ONLY the fetch: a THROW here (TypeError — offline/network) is a
      // fundamentally different case from a non-ok response. The response
      // case means the server was reachable and rejected the write, so it
      // keeps the existing rollback path below; a throw means the write never
      // left the device, so it's queued for replay instead of rolled back.
      let res: Response;
      try {
        res = await fetch("/api/nutrition/log", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
      } catch {
        const kcal = Math.round(items.reduce((s, i) => s + i.nutrients.calories, 0));
        enqueueWrite({
          method: "POST",
          url: "/api/nutrition/log",
          body,
          meta: {
            date: ctx.date,
            mealType,
            items: items.map((i) => ({ name: i.name, nutrients: i.nutrients })),
            // Ties the queue entry to this call's optimistic overlay rows so a
            // successful replay (`replayedTempIds` → `meal-log-replayed`) can
            // clear them once the revalidate brings the real server rows.
            tempIds,
          },
        });
        haptic();
        // Dock counters DO increment — the log is captured, just not synced yet.
        ctx.onCaptured?.({ count: items.length, kcal, stapleId: ctx.stapleId });
        window.dispatchEvent(
          new CustomEvent("meal-log-settled", { detail: { tempIds, ok: "queued" } })
        );
        show({ title: "Offline — saved, will sync", durationMs: 4000 });
        return true;
      }
      try {
        if (!res.ok) throw new Error("log failed");
        const { logIds } = (await res.json()) as { logIds: string[] };
        const kcal = Math.round(items.reduce((s, i) => s + i.nutrients.calories, 0));
        haptic();
        ctx.onCaptured?.({ count: items.length, kcal, stapleId: ctx.stapleId });
        window.dispatchEvent(
          new CustomEvent("meal-log-settled", { detail: { tempIds, ok: true, logIds } })
        );
        show({
          ...undoSummary(items),
          actionLabel: "Undo",
          durationMs: 5000,
          onAction: () => void undoLog(ctx, logIds, items.length, kcal, ctx.stapleId),
        });
        return true;
      } catch {
        window.dispatchEvent(
          new CustomEvent("meal-log-settled", { detail: { tempIds, ok: false } })
        );
        show({ title: "Couldn't log — try again", durationMs: 4000, variant: "error" });
        return false;
      }
    },
    [show, undoLog]
  );

  return { logItems };
}
