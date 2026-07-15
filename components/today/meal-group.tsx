"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { MealItemRow } from "./meal-item-row";
import { IconBookmark } from "@/components/icons";
import { useToast } from "@/components/ui/toast";
import { comboFromLogs } from "@/lib/combos";
import { formatCount } from "@/lib/format";
import { haptic, pressTo } from "@/lib/motion";
import type { DailyNutritionLog } from "@/lib/types";

interface MealGroupProps {
  mealType: string;
  logs: DailyNutritionLog[];
  /** ids of rows still awaiting settle/revalidate — rendered dimmed + inert. */
  pendingIds: Set<string>;
  onChanged: () => void;
}

/**
 * One meal occasion: a header (type · total) over its item rows. The total is
 * derived from the live rows so a quantity edit or removal re-counts it
 * immediately (design spec §5.1e — "the group total updates live").
 *
 * A bookmark button beside the total folds out a name field so the group can
 * be frozen into a reusable combo (POST /api/saved-meals) — recalled one-tap
 * from the ＋ sheet's COMBOS section later. Only settled (non-pending) rows
 * go into the snapshot; the button hides entirely when every row is still
 * pending, since there'd be nothing to save.
 */
export function MealGroup({ mealType, logs, pendingIds, onChanged }: MealGroupProps) {
  const { show } = useToast();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);

  const total = Math.round(logs.reduce((sum, l) => sum + (l.nutrients.calories ?? 0), 0));
  const savableLogs = logs.filter((l) => !pendingIds.has(l.id));
  const canSave = savableLogs.length > 0;

  // If every savable row vanishes while the fold-out is open (e.g. the only
  // settled row gets deleted; a pending row keeps the group mounted), close
  // the fold-out so Save can't POST an empty combo. Adjusting state during
  // render (not in an effect) is React's recommended way to react to a prop
  // change — same idiom as review-list.tsx's counts sync; React re-renders
  // immediately, so no stale frame is committed.
  if (open && !canSave) setOpen(false);

  const openSave = () => {
    setName(`${mealType} combo`);
    setOpen(true);
  };

  const doSave = async () => {
    const trimmed = name.trim();
    if (!trimmed || saving) return;
    setSaving(true);
    haptic();
    try {
      const items = comboFromLogs(savableLogs);
      const res = await fetch("/api/saved-meals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed, items }),
      });
      if (!res.ok) throw new Error("save failed");
      const { configured } = (await res.json()) as { configured: boolean };
      if (configured) {
        show({ title: `Saved '${trimmed}'`, durationMs: 4000 });
        setOpen(false);
      } else {
        show({
          title: "Combos need setup — add the Saved Meals database",
          durationMs: 5000,
        });
      }
    } catch {
      show({ title: "Couldn't save combo — try again", durationMs: 4000, variant: "error" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mt-3 rounded-[22px] border border-border bg-bg p-4">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[13.5px] font-semibold">{mealType}</span>
        <span className="flex flex-none items-center gap-2">
          <span className="text-[11.5px] tnum text-text-subtle">
            {formatCount(total)} kcal
          </span>
          {canSave && (
            <motion.button
              {...pressTo(0.9)}
              type="button"
              aria-label={open ? "Cancel saving combo" : `Save ${mealType} as a combo`}
              onClick={() => (open ? setOpen(false) : openSave())}
              className={open ? "flex-none text-text-primary" : "flex-none text-text-subtle"}
            >
              <IconBookmark size={15} />
            </motion.button>
          )}
        </span>
      </div>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.28, ease: [0.22, 1.2, 0.36, 1] }}
            className="overflow-hidden"
          >
            <div className="mt-2.5 flex items-center gap-2 pb-0.5">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Combo name"
                aria-label="Combo name"
                maxLength={60}
                autoFocus
                className="min-w-0 flex-1 rounded-xl border border-border bg-bg px-3 py-1.5 text-[13px] outline-none focus:border-text-subtle"
              />
              <button
                type="button"
                disabled={saving || !name.trim() || !canSave}
                onClick={() => void doSave()}
                className="flex-none px-1 py-1.5 text-[12px] font-semibold text-text-primary disabled:opacity-50"
              >
                Save
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="flex-none px-1 py-1.5 text-[12px] text-text-subtle"
              >
                Cancel
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="mt-2.5 flex flex-col">
        {logs.map((log) => (
          <MealItemRow
            key={log.id}
            log={log}
            name={log.name?.trim() || log.mealType}
            pending={pendingIds.has(log.id)}
            onChanged={onChanged}
          />
        ))}
      </div>
    </div>
  );
}
