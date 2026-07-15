"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Sheet } from "@/components/ui/sheet";
import { Chip } from "@/components/ui/chip";
import { useToast } from "@/components/ui/toast";
import { ReviewList } from "@/components/review-list";
import { ScanSheet } from "@/components/scan-sheet";
import { IconSearch, IconCamera, IconScan, IconChevronRight, IconX } from "@/components/icons";
import { riseIn, pressTo, haptic } from "@/lib/motion";
import { cn } from "@/lib/cn";
import { MEAL_TYPES, mealTypeForHour, type MealType } from "@/lib/meal-time";
import { localDateString } from "@/lib/date";
import { resizeImage } from "@/lib/image";
import { formatCount } from "@/lib/format";
import { useInstantLog } from "@/hooks/use-instant-log";
import { looksMultiItem } from "@/lib/query-shape";
import type { AnalyzedFood, DailyTotals, FoodItem, LogMealRequest, SavedMeal } from "@/lib/types";

// ── pure-ish helpers (display only; data math lives in lib/log-flow) ──────

/** Previous calendar day of a YYYY-MM-DD string (pure date math, no TZ). */
function previousDay(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, (m ?? 1) - 1, (d ?? 1) - 1)).toISOString().slice(0, 10);
}

/** Short display label for an arbitrary YYYY-MM-DD date (e.g. "Jun 11") — the
 *  LOG AGAIN section's non-yesterday label. Generalizes the old
 *  today-minus-one-only formatting so it also covers the 7-day-fallback route's
 *  found date, which can land further back than date−1 when a day was skipped. */
function formatDateLabel(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric" }).format(
    new Date(y ?? 0, (m ?? 1) - 1, d ?? 1)
  );
}

interface YesterdayGroup {
  mealType: MealType;
  items: AnalyzedFood[];
  kcal: number;
  /** The calendar day these items were actually logged on (recent-day's
   *  found date) — may be older than date−1 when the strict-yesterday day
   *  was skipped; drives the "Yesterday's X" vs "X · <label>" copy split. */
  sourceDate: string;
}

/** One daily-log row per item — group a past day's rows by meal for re-logging. */
function groupYesterday(meals: DailyTotals["meals"], sourceDate: string): YesterdayGroup[] {
  const by = new Map<MealType, AnalyzedFood[]>();
  for (const m of meals) {
    const arr = by.get(m.mealType) ?? [];
    arr.push({
      name: m.name ?? "Item",
      quantity: 1,
      portionDescription: "",
      servingSize: 0,
      nutrients: m.nutrients,
      confidence: "high",
    });
    by.set(m.mealType, arr);
  }
  return [...by.entries()].map(([mealType, items]) => ({
    mealType,
    items,
    kcal: Math.round(items.reduce((s, i) => s + i.nutrients.calories, 0)),
    sourceDate,
  }));
}

// GET /api/nutrition/suggest option shape (see app/api/nutrition/suggest/route.ts).
interface SuggestedOption {
  items: AnalyzedFood[];
  combinedCalories: number;
  reason: string;
}

// The sheet's MealType (7 values, from lib/meal-time) is finer-grained than
// the 4-value mealType lib/suggest-meal.ts scores against (which mirrors
// FoodItem's own 4 categories). Map the sub-meal snack variants down to
// "Snack"; "Supplement" has no food-library category to suggest against, so
// it opts out of the fetch entirely (section stays hidden — see the effect).
function toSuggestMealType(m: MealType): "Breakfast" | "Lunch" | "Dinner" | "Snack" | null {
  if (m === "Breakfast" || m === "Lunch" || m === "Dinner") return m;
  if (m === "Mid Morning Snack" || m === "Evening Snack" || m === "Snack") return "Snack";
  return null; // Supplement
}

function stapleToFood(s: FoodItem): AnalyzedFood {
  return {
    name: s.name,
    quantity: 1,
    portionDescription: s.customPortion,
    servingSize: s.servingSize,
    nutrients: s.nutrients,
    confidence: "high",
    matchedFoodId: s.id,
    source: "library",
  };
}

function SourceTag({ source }: { source?: AnalyzedFood["source"] }) {
  if (!source) return null;
  return (
    <span
      className={cn(
        "flex-none rounded-full px-2 py-0.5 text-[10px] font-semibold",
        source === "library" && "bg-good-tint text-good",
        source === "index" && "bg-surface text-text-subtle",
        source === "estimate" && "bg-status-amber/15 text-status-amber",
        source === "barcode" && "bg-surface text-text-secondary"
      )}
    >
      {source === "barcode" ? "packaged" : source}
    </span>
  );
}

function Row({ onClick, disabled, left, right }: {
  onClick: () => void;
  disabled?: boolean;
  left: React.ReactNode;
  right: React.ReactNode;
}) {
  return (
    <motion.button
      {...pressTo(0.98)}
      onTapStart={() => haptic()}
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex w-full items-center justify-between gap-3 border-b border-surface py-2.5 text-left last:border-b-0 disabled:opacity-50"
    >
      {left}
      {right}
    </motion.button>
  );
}

/**
 * One row in the COMBOS section. Name-collision-allowed combos (two saved
 * combos can share a name) means the "name · N items · total kcal" line is
 * the ONLY disambiguator between them — never render the name alone.
 * Rendered as a div (not a nested button) because edit mode needs an
 * independent ✕ control alongside the tap target; nesting a button inside
 * Row's button would be invalid HTML.
 */
function ComboRow({
  combo,
  editing,
  disabled,
  onTap,
  onRemove,
}: {
  combo: SavedMeal;
  editing: boolean;
  disabled?: boolean;
  onTap: () => void;
  onRemove: () => void;
}) {
  const kcal = Math.round(combo.items.reduce((s, i) => s + (i.nutrients.calories ?? 0), 0));
  return (
    <div className="flex w-full items-center gap-2 border-b border-surface py-2.5 last:border-b-0">
      <motion.button
        {...pressTo(0.98)}
        onTapStart={() => haptic()}
        type="button"
        disabled={disabled || editing}
        onClick={onTap}
        className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left disabled:opacity-50"
      >
        <span className="truncate text-[13.5px] font-medium">{combo.name}</span>
        <span className="flex-none text-[12px] text-text-subtle tnum">
          {combo.items.length} item{combo.items.length === 1 ? "" : "s"} · {kcal} kcal
        </span>
      </motion.button>
      {editing && (
        <button
          type="button"
          disabled={disabled}
          aria-label={`Remove ${combo.name}`}
          onClick={onRemove}
          className="flex-none rounded-full p-1 text-status-red disabled:opacity-50"
        >
          <IconX size={14} />
        </button>
      )}
    </div>
  );
}

// ── the sheet ──────────────────────────────────────────────────────────────

interface LogSheetProps {
  open: boolean;
  onClose: () => void;
  /** The day being viewed on Today — ＋ logs to it, not to the wall clock's date. */
  date: string;
}

type Review = { items: AnalyzedFood[]; method: LogMealRequest["inputMethod"] };

export function LogSheet({ open, onClose, date }: LogSheetProps) {
  const { show, dismiss } = useToast();
  // Photo review reopens the sheet on its own (open stays parent-owned).
  const [forcedOpen, setForcedOpen] = useState(false);
  const visible = open || forcedOpen;

  const [mealType, setMealType] = useState<MealType>(() => mealTypeForHour(new Date().getHours()));
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<AnalyzedFood[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);
  const [estimating, setEstimating] = useState(false);
  const [review, setReview] = useState<Review | null>(null);
  const [scanOpen, setScanOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [logged, setLogged] = useState({ count: 0, kcal: 0 });
  const [added, setAdded] = useState<Set<string>>(new Set());
  const [staples, setStaples] = useState<FoodItem[]>([]);
  const [yesterday, setYesterday] = useState<YesterdayGroup[]>([]);
  const [combos, setCombos] = useState<SavedMeal[]>([]);
  const [combosConfigured, setCombosConfigured] = useState(false);
  const [editingCombos, setEditingCombos] = useState(false);
  const [suggestPhase, setSuggestPhase] = useState<string | null>(null);
  const [suggestOptions, setSuggestOptions] = useState<SuggestedOption[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  // In-flight guard: keyed by tap target so concurrent POSTs are impossible.
  const busyKeys = useRef<Set<string>>(new Set());

  // Fresh session on every ＋ tap (photo-review reopens skip this — forcedOpen path).
  useEffect(() => {
    if (!open) return;
    setMealType(mealTypeForHour(new Date().getHours()));
    setQuery("");
    setResults([]);
    setReview(null);
    setLogged({ count: 0, kcal: 0 });
    setAdded(new Set());
    setEditingCombos(false);
  }, [open]);

  // Refetch saved combos from scratch — called from the staples/yesterday
  // load effect below (once per sheet-open) and again after a combo
  // delete/undo settles, so the list always reflects the store's truth
  // rather than trusting local optimistic edits to stay correct.
  const loadCombos = useCallback(async () => {
    try {
      const res = await fetch("/api/saved-meals");
      const data = res.ok
        ? ((await res.json()) as { combos: SavedMeal[]; configured: boolean })
        : { combos: [], configured: false };
      setCombos(Array.isArray(data.combos) ? data.combos : []);
      setCombosConfigured(Boolean(data.configured));
    } catch {
      setCombos([]);
      setCombosConfigured(false);
    }
  }, []);

  // Staples + yesterday's meals + saved combos, refetched per open.
  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    fetch("/api/foods")
      .then((r) => (r.ok ? r.json() : []))
      .then((foods: FoodItem[]) => {
        if (cancelled || !Array.isArray(foods)) return;
        const daily = foods.filter((f) => f.frequency === "Daily Staple");
        setStaples(daily.length ? daily : foods.filter((f) => f.frequency === "Regular"));
      })
      .catch(() => {});
    fetch(`/api/nutrition/recent-day?before=${date}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((t: { date: string | null; meals: DailyTotals["meals"] } | null) => {
        if (!cancelled && t?.date) setYesterday(groupYesterday(t.meals, t.date));
        else if (!cancelled) setYesterday([]);
      })
      .catch(() => {});
    void loadCombos();
    return () => {
      cancelled = true;
    };
  }, [visible, date, loadCombos]);

  // "Suggested for you" — cycle-aware meal suggestions. Fetched once per open
  // and refetched whenever the meal-type chip changes (dep below); aborted on
  // close or chip change. No loading state: the section is simply absent
  // until data lands, and stays hidden on empty options or a fetch error —
  // this is a bonus surface, never worth an error state.
  useEffect(() => {
    if (!visible) return;
    const suggestMealType = toSuggestMealType(mealType);
    if (!suggestMealType) {
      setSuggestOptions([]);
      setSuggestPhase(null);
      return;
    }
    const controller = new AbortController();
    fetch(`/api/nutrition/suggest?mealType=${suggestMealType}&date=${date}`, {
      signal: controller.signal,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { phase: string | null; options: SuggestedOption[] } | null) => {
        setSuggestPhase(data?.phase ?? null);
        setSuggestOptions(Array.isArray(data?.options) ? data.options : []);
      })
      .catch(() => {
        if (controller.signal.aborted) return; // superseded — newer request owns the UI
        setSuggestOptions([]);
        setSuggestPhase(null);
      });
    return () => controller.abort();
  }, [visible, mealType, date]);

  // Debounced search (250ms); abort + ignore stale responses on every keystroke.
  // Gated on visibility — no search work while the sheet is closed.
  useEffect(() => {
    const q = query.trim();
    if (!q || !visible) {
      setResults([]);
      setSearching(false);
      return;
    }
    setSearchFailed(false);
    const controller = new AbortController();
    setSearching(true);
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/foods/search?q=${encodeURIComponent(q)}`, {
          signal: controller.signal,
        });
        if (!res.ok) {
          setSearchFailed(true);
          setResults([]);
          setSearching(false);
          return;
        }
        const data = await res.json();
        setResults(Array.isArray(data) ? data : []);
        setSearching(false);
      } catch {
        if (controller.signal.aborted) return; // superseded — newer query owns the UI
        setSearchFailed(true);
        setResults([]);
        setSearching(false);
      }
    }, 250);
    return () => {
      clearTimeout(t);
      controller.abort();
    };
  }, [query, visible]);

  const handleClose = useCallback(() => {
    setForcedOpen(false);
    onClose();
  }, [onClose]);

  const { logItems: rawLogItems } = useInstantLog();
  const logItems = useCallback(
    (
      items: AnalyzedFood[],
      flags: boolean[],
      method: LogMealRequest["inputMethod"],
      stapleId?: string,
      overrides?: { mealType: MealType }
    ) =>
      rawLogItems(
        items,
        flags,
        {
          date, mealType, method, stapleId,
          onCaptured: ({ count, kcal, stapleId: sid }) => {
            setLogged((l) => ({ count: l.count + count, kcal: l.kcal + kcal }));
            if (sid) setAdded((s) => new Set(s).add(sid));
          },
          onUndone: ({ count, kcal, stapleId: sid }) => {
            setLogged((l) => ({ count: Math.max(0, l.count - count), kcal: Math.max(0, l.kcal - kcal) }));
            if (sid) setAdded((s) => { const n = new Set(s); n.delete(sid); return n; });
          },
        },
        overrides
      ),
    [rawLogItems, date, mealType]
  );

  /**
   * Instant log with double-tap guard.
   * @param key - unique tap-target identifier; if already in-flight, the call is ignored.
   *              search row: source+name, log-again group: "group:mealType",
   *              staple chip: staple id, estimate row: "estimate".
   * @param overrides - LOG AGAIN's own meal type, so a group re-logs under
   *              the meal it was originally recorded as rather than the
   *              sheet's currently-selected chip. Every other caller omits
   *              this, so nothing else changes (combos deliberately keep
   *              current-chip semantics).
   */
  const instantLog = useCallback(
    async (
      items: AnalyzedFood[],
      key: string,
      stapleId?: string,
      overrides?: { mealType: MealType }
    ): Promise<boolean> => {
      if (busyKeys.current.has(key)) return false;
      busyKeys.current.add(key);
      try {
        return await logItems(items, items.map(() => false), "Quick Log", stapleId, overrides);
      } finally {
        busyKeys.current.delete(key);
      }
    },
    [logItems]
  );

  // Delete a saved combo (Edit mode's per-row ✕). Optimistic removal so the
  // row disappears immediately; DELETE archives it server-side. The Undo
  // toast re-POSTs the combo's captured name+items snapshot to recreate it
  // (archived rows can't be un-archived through this API, same shape as
  // meal-item-row's restore()) — restoredRef.current guards against a
  // double-tapped Undo re-posting twice. Combos are refetched from the store
  // after either settles (delete or restore) so local state never drifts
  // from the truth.
  const deleteCombo = useCallback(
    async (combo: SavedMeal) => {
      const key = `combo-del:${combo.id}`;
      if (busyKeys.current.has(key)) return;
      busyKeys.current.add(key);
      haptic();
      setCombos((cs) => cs.filter((c) => c.id !== combo.id));
      try {
        const res = await fetch(`/api/saved-meals/${combo.id}`, { method: "DELETE" });
        if (!res.ok) throw new Error("delete failed");
        const restoredRef = { current: false };
        show({
          title: `'${combo.name}' removed`,
          actionLabel: "Undo",
          durationMs: 5000,
          onAction: () => {
            if (restoredRef.current) return;
            restoredRef.current = true;
            void (async () => {
              try {
                const r = await fetch("/api/saved-meals", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ name: combo.name, items: combo.items }),
                });
                if (!r.ok) throw new Error("restore failed");
              } catch {
                show({ title: "Couldn't undo — try again", durationMs: 4000, variant: "error" });
              } finally {
                void loadCombos();
              }
            })();
          },
        });
      } catch {
        show({ title: "Couldn't remove — try again", durationMs: 4000, variant: "error" });
      } finally {
        busyKeys.current.delete(key);
        void loadCombos();
      }
    },
    [show, loadCombos]
  );

  // Log the whole reviewed list in ONE POST, then clear the review. The undo
  // toast + optimistic-row events + dock tick all come from logItems.
  const handleReviewLogAll = useCallback(
    async (adjusted: AnalyzedFood[], saveFlags: boolean[]) => {
      if (!review) return;
      setBusy(true);
      const ok = await logItems(adjusted, saveFlags, review.method);
      setBusy(false);
      if (ok) setReview(null);
    },
    [review, logItems]
  );

  // "Log what I typed" escape hatch: send the raw query to the LLM analyzer,
  // tag every item as an estimate (so the review list shows the honest amber
  // "check me" badge), and hand off to the review list for per-item quantity +
  // save-to-library + logging. Always reachable — no sentence gating.
  const runEstimate = useCallback(async () => {
    const text = query.trim();
    if (!text || estimating || busyKeys.current.has("estimate")) return;
    busyKeys.current.add("estimate");
    setEstimating(true);
    try {
      const res = await fetch("/api/nutrition/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, inputMethod: "Manual" }),
      });
      if (res.status === 429) {
        show({ title: "Analysis is busy — try again", durationMs: 4000, variant: "error" });
        return;
      }
      if (!res.ok) throw new Error("analyze failed");
      const { items } = (await res.json()) as { items: AnalyzedFood[] };
      if (!items?.length) {
        show({ title: "Couldn't read that — try different words", durationMs: 4000 });
        return;
      }
      const estimated = items.map((i) => ({ ...i, source: "estimate" as const }));
      setReview({ items: estimated, method: "Manual" });
      setQuery("");
    } catch {
      show({ title: "Couldn't estimate — try again", durationMs: 4000, variant: "error" });
    } finally {
      busyKeys.current.delete("estimate");
      setEstimating(false);
    }
  }, [query, estimating, show]);

  // Photo: close immediately, analyze in the background, review via toast action.
  // `kind: "label"` routes the analyze-image call down the nutrition-label
  // branch (ScanSheet's "snap the label" escape hatch); plate photos omit it.
  const handlePhoto = useCallback(
    async (file: File, kind?: "label") => {
      handleClose();
      const pendingId = show({ title: "Analyzing photo…", durationMs: 60000 });
      // Let Today render a quiet "Analyzing…" pending meal row while the photo
      // flow runs in the background (Plan-3 carry-forward). The id ties the
      // start/end events together so overlapping photos each clear their own row;
      // date scopes the row to the day the analysis started on (survives swipes).
      window.dispatchEvent(
        new CustomEvent("photo-analyzing", { detail: { id: pendingId, date } })
      );
      // Bound the analyze fetch so a hung request can't leave the row spinning
      // forever — the finally below always clears the pending row.
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 90_000);
      let timedOut = false;
      try {
        const { base64, mimeType } = await resizeImage(file);
        const res = await fetch("/api/nutrition/analyze-image", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ image: base64, mimeType, kind }),
          signal: controller.signal,
        });
        if (res.status === 429) {
          show({ title: "Analysis is busy — try again", durationMs: 4000, variant: "error" });
          return;
        }
        if (!res.ok) throw new Error("analysis failed");
        const { items } = (await res.json()) as { items: AnalyzedFood[] };
        if (!items?.length) {
          show({
            title:
              kind === "label"
                ? "Couldn't read that label — try a clearer photo"
                : "No food found in that photo",
            durationMs: 4000,
          });
          return;
        }
        show({
          title: "Photo analyzed",
          sub: items.map((i) => i.name).join(", "),
          actionLabel: "Review",
          durationMs: 15000,
          onAction: () => {
            // Append to any in-progress review queue so rapid back-to-back photos
            // don't drop already-queued items. Note: closing the backdrop mid-review
            // intentionally discards the remaining queue (documented interim behaviour).
            setReview((r) =>
              r ? { ...r, items: [...r.items, ...items] } : { items, method: "Image" }
            );
            setForcedOpen(true);
          },
        });
      } catch (err) {
        timedOut = err instanceof Error && err.name === "AbortError";
        if (timedOut) {
          show({ title: "Photo analysis timed out", durationMs: 4000, variant: "error" });
        } else {
          show({ title: "Couldn't analyze photo — try again", durationMs: 4000, variant: "error" });
        }
      } finally {
        // Always fire — success, error, or timeout — so the spinner never sticks.
        clearTimeout(timeout);
        dismiss(pendingId);
        window.dispatchEvent(new CustomEvent("photo-analyzed", { detail: { id: pendingId } }));
      }
    },
    [handleClose, show, dismiss, date]
  );

  const q = query.trim();

  return (
    <>
      {/* Outside the Sheet so it survives the close-on-capture photo flow. */}
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void handlePhoto(file);
        }}
      />
      <Sheet open={visible} onClose={handleClose} label="Log food">
        {review ? (
          <ReviewList
            items={review.items}
            mealType={mealType}
            busy={busy}
            onLogAll={handleReviewLogAll}
            onCancel={() => setReview(null)}
          />
        ) : (
          <div className="flex min-h-[40svh] flex-col">
            <motion.div
              {...riseIn(0)}
              className="-mx-5 flex gap-1.5 overflow-x-auto px-5 pb-1 scrollbar-hide"
            >
              {MEAL_TYPES.map((m) => (
                <Chip
                  key={m}
                  selected={m === mealType}
                  onClick={() => setMealType(m)}
                  className="flex-none whitespace-nowrap"
                >
                  {m}
                </Chip>
              ))}
            </motion.div>

            <motion.div
              {...riseIn(1)}
              className="mt-3 flex items-center gap-2.5 rounded-2xl border border-border px-3.5 py-3"
            >
              <IconSearch size={15} strokeWidth={2} className="flex-none text-text-subtle" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="search or describe…"
                enterKeyHint="go"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && q) void runEstimate();
                }}
                className="min-w-0 flex-1 bg-transparent text-[13.5px] outline-none placeholder:text-text-subtle"
                aria-label="Search or describe food"
              />
              <motion.button
                {...pressTo(0.94)}
                type="button"
                aria-label="Photograph your plate"
                onClick={() => fileRef.current?.click()}
                className="flex-none text-text-primary"
              >
                <IconCamera size={17} />
              </motion.button>
              <motion.button
                {...pressTo(0.94)}
                type="button"
                aria-label="Scan a barcode or label"
                onClick={() => setScanOpen(true)}
                className="flex-none text-text-primary"
              >
                <IconScan size={17} />
              </motion.button>
            </motion.div>

            {q ? (
              <div className="mt-2">
                {(() => {
                  const renderRow = (r: AnalyzedFood) => {
                    const rowKey = `${r.source}:${r.matchedFoodId ?? r.name}`;
                    return (
                      <Row
                        key={rowKey}
                        disabled={busyKeys.current.has(rowKey)}
                        onClick={() => {
                          if (r.source === "estimate") setReview({ items: [r], method: "Manual" });
                          else void instantLog([r], rowKey).then((ok) => ok && setQuery(""));
                        }}
                        left={
                          <span className="flex min-w-0 items-center gap-2 text-[13.5px]">
                            <span className="truncate font-medium">{r.name}</span>
                            <SourceTag source={r.source} />
                          </span>
                        }
                        right={
                          <span className="flex-none text-[12px] text-text-subtle tnum">
                            {r.portionDescription} · {Math.round(r.nutrients.calories)}
                          </span>
                        }
                      />
                    );
                  };
                  // Placement of the "Log '<q>'" AI-estimate action:
                  //  · name lookups → exact library hits first, then the escape
                  //    hatch, then fuzzy index neighbours (original order);
                  //  · described meals ("2 idli with sambar…") → the estimate
                  //    action FIRST — it was buried under single-word fuzzy
                  //    matches exactly when the user had described a full meal.
                  const libraryRows = results.filter((r) => r.source === "library");
                  const otherRows = results.filter((r) => r.source !== "library");
                  const estimateRow = (
                    <motion.button
                      {...pressTo(0.98)}
                      onTapStart={() => haptic()}
                      type="button"
                      onClick={() => void runEstimate()}
                      disabled={estimating}
                      className="flex w-full items-center justify-between gap-3 rounded-xl bg-status-amber/5 px-2.5 py-2.5 text-left disabled:opacity-50"
                    >
                      <span className="flex min-w-0 items-center gap-2 text-[13.5px]">
                        <span className="truncate font-semibold">
                          {estimating ? "Estimating…" : <>Log “{q}”</>}
                        </span>
                        <span className="flex-none rounded-full bg-status-amber/15 px-2 py-0.5 text-[10px] font-semibold text-status-amber">
                          estimate
                        </span>
                      </span>
                      <span className="flex flex-none items-center gap-1.5">
                        <span className="text-[11px] text-text-subtle">AI estimate</span>
                        <IconChevronRight size={15} className="flex-none text-text-subtle" />
                      </span>
                    </motion.button>
                  );
                  const described = looksMultiItem(q);
                  return (
                    <>
                      {described && estimateRow}
                      {libraryRows.map(renderRow)}
                      {!described && estimateRow}
                      {otherRows.map(renderRow)}
                      {searching && (
                        <p className="px-1 py-3 text-[12.5px] text-text-subtle">Searching…</p>
                      )}
                      {!searching && searchFailed && (
                        <p className="px-1 py-3 text-[12.5px] text-text-subtle">
                          Search hiccuped — try again
                        </p>
                      )}
                    </>
                  );
                })()}
              </div>
            ) : (
              <>
                {yesterday.length > 0 && (
                  <motion.div {...riseIn(2)} className="mt-5">
                    <div className="caps-label">Log again</div>
                    <div className="mt-1">
                      {yesterday.map((g) => {
                        const groupKey = `group:${g.mealType}`;
                        // Two independent gates for "Yesterday's X": the found
                        // day is date−1 (nearest-day) AND the sheet is on
                        // today's wall-clock date — backfilling Jul 10 must
                        // never call Jul 9 "yesterday".
                        const label =
                          g.sourceDate === previousDay(date) && date === localDateString()
                            ? `Yesterday’s ${g.mealType.toLowerCase()}`
                            : `${g.mealType} · ${formatDateLabel(g.sourceDate)}`;
                        return (
                          <Row
                            key={g.mealType}
                            disabled={busyKeys.current.has(groupKey)}
                            onClick={() => void instantLog(g.items, groupKey, undefined, { mealType: g.mealType })}
                            left={
                              <span className="text-[13px] font-medium">{label}</span>
                            }
                            right={
                              <span className="flex-none text-[11px] text-text-subtle tnum">
                                {g.items.length} item{g.items.length === 1 ? "" : "s"} · {g.kcal} kcal
                              </span>
                            }
                          />
                        );
                      })}
                    </div>
                  </motion.div>
                )}
                {suggestOptions.length > 0 && (
                  <motion.div {...riseIn(3)} className="mt-5">
                    <div className="caps-label">
                      Suggested{suggestPhase ? ` · ${suggestPhase}` : ""}
                    </div>
                    <div className="mt-1">
                      {suggestOptions.map((option, idx) => {
                        const key = `suggest:${idx}`;
                        const names = option.items.map((i) => i.name).join(" + ");
                        return (
                          <motion.button
                            key={key}
                            {...pressTo(0.98)}
                            onTapStart={() => haptic()}
                            type="button"
                            disabled={busyKeys.current.has(key)}
                            onClick={() => void instantLog(option.items, key)}
                            className="flex w-full flex-col items-start gap-0.5 border-b border-surface py-2.5 text-left last:border-b-0 disabled:opacity-50"
                          >
                            <span className="flex w-full items-center justify-between gap-2">
                              <span className="truncate text-[13.5px] font-medium">{names}</span>
                              <span className="flex-none text-[12px] text-text-subtle tnum">
                                {formatCount(option.combinedCalories)} kcal
                              </span>
                            </span>
                            <span className="truncate text-[11px] text-text-subtle">
                              {option.reason}
                            </span>
                          </motion.button>
                        );
                      })}
                    </div>
                  </motion.div>
                )}
                {combosConfigured && combos.length > 0 && (
                  <motion.div {...riseIn(4)} className="mt-5">
                    <div className="flex items-center justify-between">
                      <div className="caps-label">Combos</div>
                      <button
                        type="button"
                        aria-pressed={editingCombos}
                        onClick={() => setEditingCombos((e) => !e)}
                        className="caps-label"
                      >
                        {editingCombos ? "Done" : "Edit"}
                      </button>
                    </div>
                    <div className="mt-1">
                      {combos.map((c) => {
                        const key = `combo:${c.id}`;
                        return (
                          <ComboRow
                            key={c.id}
                            combo={c}
                            editing={editingCombos}
                            disabled={busyKeys.current.has(key) || busyKeys.current.has(`combo-del:${c.id}`)}
                            onTap={() => void instantLog(c.items, key)}
                            onRemove={() => void deleteCombo(c)}
                          />
                        );
                      })}
                    </div>
                  </motion.div>
                )}
                {staples.length > 0 && (
                  <motion.div {...riseIn(5)} className="mt-5">
                    <div className="caps-label">Staples</div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {staples.map((s) => (
                        <Chip
                          key={s.id}
                          selected={added.has(s.id)}
                          disabled={busyKeys.current.has(s.id)}
                          onClick={() => void instantLog([stapleToFood(s)], s.id, s.id)}
                        >
                          {s.name}
                          {added.has(s.id) ? " ✓" : ""}
                        </Chip>
                      ))}
                    </div>
                  </motion.div>
                )}
              </>
            )}

            {logged.count > 0 && (
              <motion.div {...riseIn(0)} className="sticky bottom-0 mt-auto pt-4">
                <div className="flex items-center justify-between rounded-2xl bg-accent px-[18px] py-3.5 text-accent-ink">
                  <span className="text-[13px] font-semibold tnum">
                    {logged.count} logged · {logged.kcal} kcal
                  </span>
                  <motion.button
                    {...pressTo(0.94)}
                    type="button"
                    onClick={handleClose}
                    className="text-[13px] font-bold"
                  >
                    Done
                  </motion.button>
                </div>
              </motion.div>
            )}
          </div>
        )}
      </Sheet>
      {/* AFTER the log Sheet: both Sheets share z-[60]/z-[61], so with equal
          z-index the LATER sibling paints on top — rendered before it, the
          scanner opened invisibly behind the log sheet. */}
      <ScanSheet
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        onBarcode={(item) => {
          setScanOpen(false);
          setReview({ items: [item], method: "Manual" });
        }}
        onLabelPhoto={(file) => {
          setScanOpen(false);
          void handlePhoto(file, "label");
        }}
      />
    </>
  );
}
