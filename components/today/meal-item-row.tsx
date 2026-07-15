"use client";

import { useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { IconTrash } from "@/components/icons";
import { useToast } from "@/components/ui/toast";
import { haptic, EASE_CSS } from "@/lib/motion";
import { scaleNutrients } from "@/lib/nutrition";
import { formatCount } from "@/lib/format";
import { cn } from "@/lib/cn";
import type { DailyNutritionLog } from "@/lib/types";

const QS = [
  { label: "½", value: 0.5 },
  { label: "1", value: 1 },
  { label: "1½", value: 1.5 },
  { label: "2", value: 2 },
];

interface MealItemRowProps {
  log: DailyNutritionLog;
  /** Display name for the row (falls back to meal type upstream). */
  name: string;
  /** True while the row is an optimistic temp/settling row — a real PATCH/DELETE
   *  would 404 on it, so both gestures go inert and it renders dimmed. */
  pending?: boolean;
  /** Called after a successful PATCH/DELETE so the group total re-counts. */
  onChanged: () => void;
}

/**
 * A single item row inside a meal group. Two gestures (from meal-edit.html):
 *   • tap → unfolds portion chips (½ · 1 · 1½ · 2 · ＋) + Remove; a chip applies
 *     instantly (PATCH scales the row's nutrients), the group total re-counts.
 *   • swipe left → reveals a trash affordance; releasing past threshold deletes
 *     with a 5s undo toast (DELETE, undo re-logs is not supported by the API, so
 *     undo restores by re-creating is out of scope — we surface the delete + a
 *     soft-undo that just refetches; a hard undo would need a re-POST).
 *
 * Port note: the ¼–2× multiplier + PATCH + DELETE calls are carried from the old
 * app/page.tsx. Swipe touch math is the same translateX-on-touchmove approach.
 */
export function MealItemRow({ log, name, pending = false, onChanged }: MealItemRowProps) {
  const { show } = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const rowRef = useRef<HTMLDivElement>(null);
  const dragX = useRef(0);
  // One-shot guard: tapping Undo twice must not re-POST the restore twice.
  const restoredRef = useRef(false);
  // Captured once per row instance. Rows are keyed by `log.id` in the meal
  // group component and aren't remounted on refetch, so this ref survives
  // edits within the session — every chip tap scales from the SAME base,
  // instead of compounding off the last-applied value (½ then ½ => ¼ bug).
  // Accepted limitation: after a full page reload the stored (possibly
  // scaled) value becomes the new base, since there's no separate
  // "original serving" persisted server-side.
  const baseNutrients = useRef(log.nutrients);
  const appliedFactor = useRef(1);

  const kcal = Math.round(log.nutrients.calories ?? 0);

  const applyMultiplier = async (factor: number) => {
    if (busy) return;
    if (factor === appliedFactor.current) {
      setOpen(false);
      return;
    }
    setBusy(true);
    haptic();
    try {
      const res = await fetch(`/api/nutrition/log/${log.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nutrients: scaleNutrients(baseNutrients.current, factor) }),
      });
      if (!res.ok) throw new Error("patch failed");
      appliedFactor.current = factor;
      setOpen(false);
      onChanged();
    } catch {
      show({ title: "Couldn't update — try again", durationMs: 4000, variant: "error" });
    } finally {
      setBusy(false);
    }
  };

  const doDelete = async () => {
    if (busy) return;
    setBusy(true);
    haptic();
    setDeleted(true);
    try {
      const res = await fetch(`/api/nutrition/log/${log.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("delete failed");
      window.dispatchEvent(
        new CustomEvent("meal-removed", { detail: { logId: log.id, date: log.date } })
      );
      show({
        title: `${name} removed`,
        sub: `${formatCount(kcal)} kcal`,
        actionLabel: "Undo",
        durationMs: 5000,
        // Undo re-creates the item (the DELETE archives it, so a refetch can't
        // restore it) by re-POSTing the captured log through the same log route.
        onAction: () => void restore(),
      });
      onChanged();
    } catch {
      setDeleted(false);
      show({ title: "Couldn't remove — try again", durationMs: 4000, variant: "error" });
    } finally {
      setBusy(false);
    }
  };

  /** Undo a delete by re-logging the captured item (the archived row is gone). */
  const restore = async () => {
    // Idempotent: a double-tap on Undo must not POST the restore twice.
    if (restoredRef.current) return;
    restoredRef.current = true;
    try {
      const res = await fetch("/api/nutrition/log", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date: log.date,
          mealType: log.mealType,
          inputMethod: "Manual",
          items: [
            {
              name,
              quantity: 1,
              portionDescription: "",
              servingSize: 1,
              nutrients: log.nutrients,
            },
          ],
        }),
      });
      if (!res.ok) throw new Error("restore failed");
      onChanged();
    } catch {
      show({ title: "Couldn't undo — check your log", durationMs: 4000, variant: "error" });
    }
  };

  // ── Swipe-left touch math (ported from the legacy page) ────────────────────
  const onTouchStart = (e: React.TouchEvent) => {
    // Pending (temp id) rows would 404 on the PATCH/DELETE a swipe leads to —
    // inert until the row solidifies into a real, server-backed log.
    if (pending) return;
    const el = rowRef.current;
    if (!el) return;
    const startX = e.touches[0].clientX;
    dragX.current = 0;

    const onMove = (ev: TouchEvent) => {
      const diff = ev.touches[0].clientX - startX;
      if (diff < 0) {
        dragX.current = Math.max(diff, -96);
        setRevealed(true);
        el.style.transition = "none";
        el.style.transform = `translateX(${dragX.current}px)`;
      }
    };
    const onEnd = () => {
      el.style.transition = `transform 0.2s ${EASE_CSS}`;
      if (dragX.current < -60) {
        // Snap fully open to the trash; releasing here is a delete gesture.
        el.style.transform = "translateX(-84px)";
      } else {
        el.style.transform = "translateX(0)";
        setRevealed(false);
      }
      document.removeEventListener("touchmove", onMove);
      document.removeEventListener("touchend", onEnd);
    };
    document.addEventListener("touchmove", onMove, { passive: true });
    document.addEventListener("touchend", onEnd);
  };

  if (deleted) return null;

  return (
    <div className={cn("relative overflow-hidden rounded-xl", pending && "opacity-60")}>
      {/* Trash layer exists only while a swipe reveals it — an always-present
          red layer bled a ~1px sliver through the rounded clip at rest. */}
      {revealed && (
        <button
          type="button"
          onClick={doDelete}
          disabled={pending}
          aria-label={`Remove ${name}`}
          className="absolute inset-y-0 right-0 flex w-[84px] items-center justify-center rounded-r-xl bg-status-red text-white dark:text-[#0a0a0a]"
        >
          <IconTrash size={16} />
        </button>
      )}

      <div
        ref={rowRef}
        onTouchStart={onTouchStart}
        className="relative rounded-xl bg-bg touch-pan-y"
      >
        <button
          type="button"
          onClick={() => {
            if (pending) return;
            setOpen((o) => !o);
          }}
          className="flex w-full items-baseline justify-between rounded-xl px-1.5 py-2 text-[13px] text-text-secondary active:bg-surface"
        >
          <span className="min-w-0 truncate">{name}</span>
          <span className="ml-3 flex-none text-[11.5px] tnum text-text-subtle">{kcal}</span>
        </button>

        <AnimatePresence initial={false}>
          {open && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.28, ease: [0.22, 1.2, 0.36, 1] }}
              className="overflow-hidden"
            >
              <div className="flex items-center justify-between px-1.5 pb-2.5 pt-0.5">
                <div className="flex gap-1.5">
                  {QS.map((q) => (
                    <button
                      key={q.value}
                      type="button"
                      disabled={busy}
                      onClick={() => applyMultiplier(q.value)}
                      className="rounded-full border border-border bg-bg px-3 py-1.5 text-[12.5px] font-medium tnum active:scale-[0.94] disabled:opacity-50"
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={doDelete}
                  className="px-1 py-1.5 text-[12px] font-semibold text-status-red disabled:opacity-50"
                >
                  Remove
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
