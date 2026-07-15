"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Card, CardLabel } from "@/components/ui/card";
import { Sheet } from "@/components/ui/sheet";
import { PhotoGrid } from "@/components/skincare/photo-grid";
import { IconCheck, IconChevronRight, IconCamera } from "@/components/icons";
import { useToast } from "@/components/ui/toast";
import { riseIn, pressTo, haptic } from "@/lib/motion";
import { cn } from "@/lib/cn";
import { localDateString } from "@/lib/date";
import { resizeImage } from "@/lib/image";
import { AM_ROUTINE, PM_ROUTINE } from "@/lib/skincare";
import type { AMProduct, PMProduct, CalendarDay } from "@/lib/skincare";
import type { CyclePhase } from "@/lib/cycle";
import type { SkinPhoto } from "@/lib/types";

interface SkincareData {
  entry: {
    amProducts: AMProduct[];
    pmProducts: PMProduct[];
    amDone: boolean;
    pmDone: boolean;
    skinNotes: string;
  } | null;
  streaks: { amStreak: number; pmStreak: number };
  calendar: CalendarDay[];
}

/**
 * Static-per-phase cycle×skin preview copy. One bold phrase per line; quiet grey
 * body. A generic fallback covers the no-cycle-data case (self-host without the
 * cycle DB, or a fresh account).
 */
const PHASE_VOICE: Record<CyclePhase, { text: string; emphasis: string; tail: string }> = {
  Menstrual: { text: "Period week — skin can feel dry and reactive. ", emphasis: "Keep it gentle", tail: " and skip actives tonight." },
  Follicular: { text: "Follicular phase — skin is at its calmest. ", emphasis: "A good week for actives", tail: " like your treatment." },
  Ovulation: { text: "Ovulation — skin looks its best but oilier. ", emphasis: "A light layer", tail: " is all you need now." },
  Luteal: { text: "Luteal week — skin gets oilier. ", emphasis: "Lighter moisturizer", tail: " works better now." },
};
const GENERIC_VOICE = { text: "Tonight's routine, then rest. ", emphasis: "Consistency", tail: " is what your skin reads best." };

/** "Jun 12" — short month + day, timezone-safe (noon-anchor dodges DST
 * rollbacks). Same idiom as app/cycle/page.tsx's HISTORY rows. */
function formatShortDate(iso: string): string {
  return new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** Whole days between `dateStr` and today, same noon-anchor idiom — used
 * only for the PHOTOS staleness nudge ("Last photo N days ago"). */
function daysSince(dateStr: string): number {
  const then = new Date(`${dateStr}T12:00:00`);
  const today = new Date(`${localDateString()}T12:00:00`);
  return Math.round((today.getTime() - then.getTime()) / 86400000);
}

export default function SkincarePage() {
  const { show } = useToast();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [streaks, setStreaks] = useState({ amStreak: 0, pmStreak: 0 });
  const [calendar, setCalendar] = useState<CalendarDay[]>([]);
  const [phase, setPhase] = useState<CyclePhase | "">("");

  // Form state
  const [amProducts, setAmProducts] = useState<AMProduct[]>([]);
  const [pmProducts, setPmProducts] = useState<PMProduct[]>([]);
  const [skinNotes, setSkinNotes] = useState("");
  const [amExpanded, setAmExpanded] = useState(false);
  // null = unknown (fetch failed); only a successful load confirms true/false.
  const [hasEntry, setHasEntry] = useState<boolean | null>(null);

  // PHOTOS fold-out: capture, timeline, two-photo compare, staleness nudge.
  // Own fetch + own riseIn slot — deliberately NOT part of fetchData below
  // (skincare's routine load must not depend on the Notion Skin Photos DB
  // existing at all; an unconfigured self-host install just never renders
  // this section — see fetchPhotos).
  const [photosOpen, setPhotosOpen] = useState(false);
  const [skinPhotos, setSkinPhotos] = useState<SkinPhoto[]>([]);
  const [photosConfigured, setPhotosConfigured] = useState(false);
  const [photoEditMode, setPhotoEditMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null);
  const [deletingPhotoId, setDeletingPhotoId] = useState<string | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  // Guards the <img onError> refetch to exactly one request per stale
  // batch: if several thumbnails (or the two in COMPARE) go stale around
  // the same moment, each fires its own onError — without this, that's one
  // refetch per broken image instead of one for the whole list. Re-armed
  // (reset to false) when fetchPhotos settles — success OR failure — so a
  // later expiry (an hour on) still gets its own single refetch. Re-arming
  // on failure matters: a refetch that itself fails (expiry + network blip
  // coinciding) must not latch the guard forever, or broken thumbnails and
  // all future auto-heal would stay dead until a manual reload. No loop
  // risk in re-arming: a broken <img> whose src is unchanged doesn't
  // spontaneously re-fire onError, so the next refetch only happens on the
  // next genuine expiry event.
  const refetchedOnErrorRef = useRef(false);

  const fetchPhotos = useCallback(() => {
    return fetch("/api/skin-photos")
      .then((r) => {
        if (!r.ok) throw new Error("skin photos failed");
        return r.json() as Promise<{ photos: SkinPhoto[]; configured: boolean }>;
      })
      .then((data) => {
        setSkinPhotos(data.photos ?? []);
        setPhotosConfigured(data.configured);
        // Every fresh list carries new signed URLs, so a two-tap delete
        // armed against a specific photo id, or a compare selection
        // pointing at ids that may no longer exist, must not survive —
        // same "reset the arm on refetch" lesson as cycle's HISTORY fold
        // (app/cycle/page.tsx fetchData, commit 51090ed). Edit MODE itself
        // deliberately survives a refetch: it's a batch toggle, not a
        // per-item arm, same as components/log-sheet.tsx's editingCombos
        // surviving deleteCombo's list update — deleting photo 1 of 3
        // shouldn't kick you out of edit mode before photo 2.
        setConfirmingDeleteId(null);
        setSelectedIds([]);
      })
      .catch(() => {
        // Silent: this is a secondary fold, not the page's main load, and
        // an unconfigured backend is indistinguishable from a network blip
        // from here. photosConfigured just stays at its last-known value
        // (false until a load has ever succeeded), so the section quietly
        // doesn't render — the optional-store trio's "degrade honestly,
        // don't error" posture, applied client-side.
      })
      .finally(() => {
        // Re-arm the onError refetch guard on success AND failure — see
        // refetchedOnErrorRef's declaration comment for why the failure
        // path matters (and why re-arming can't loop).
        refetchedOnErrorRef.current = false;
      });
  }, []);

  useEffect(() => {
    fetchPhotos();
  }, [fetchPhotos]);

  const handlePhotoImgError = useCallback(() => {
    if (refetchedOnErrorRef.current) return;
    refetchedOnErrorRef.current = true;
    fetchPhotos();
  }, [fetchPhotos]);

  const handlePhotoUpload = useCallback(
    async (file: File) => {
      // Reentrancy guard: today's only callers are the capture buttons,
      // which are already disabled while uploadingPhoto — this is the belt
      // for any future caller (drag-drop, paste) that doesn't share that
      // disabled state.
      if (uploadingPhoto) return;
      setUploadingPhoto(true);
      try {
        const { base64, mimeType } = await resizeImage(file);
        const r = await fetch("/api/skin-photos", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ image: base64, mimeType }),
        });
        const payload = await r.json().catch(() => null);
        if (!r.ok) {
          // 413 (too large) / 429 (storage busy) bodies carry a specific,
          // user-actionable `error` string — surface it verbatim rather
          // than a generic fallback.
          show({ title: payload?.error ?? "Couldn't upload — try again", variant: "error" });
          return;
        }
        // configured:false shouldn't be reachable here — the capture
        // buttons only render once photosConfigured is already true — but
        // handled defensively rather than assumed.
        if (payload?.configured === false) return;
        await fetchPhotos();
      } catch {
        show({ title: "Couldn't upload — try again", variant: "error" });
      } finally {
        setUploadingPhoto(false);
      }
    },
    [uploadingPhoto, show, fetchPhotos]
  );

  const togglePhotoSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      // Max 2 — a third tap while two are already selected is a silent
      // no-op (no error, nothing to undo) rather than swapping one out.
      if (prev.length >= 2) return prev;
      return [...prev, id];
    });
  }, []);

  const handleDeletePhotoTap = useCallback(
    async (photo: SkinPhoto) => {
      if (confirmingDeleteId !== photo.id) {
        haptic();
        setConfirmingDeleteId(photo.id);
        return;
      }
      haptic();
      setDeletingPhotoId(photo.id);
      try {
        const r = await fetch(`/api/skin-photos/${photo.id}`, { method: "DELETE" });
        if (!r.ok) {
          const payload = await r.json().catch(() => null);
          show({ title: payload?.error ?? "Couldn't delete — try again", variant: "error" });
          // Left armed on failure (matches cycle's handleDeleteEntry) — a
          // retry is just another tap, not a re-arm.
          return;
        }
        await fetchPhotos();
      } catch {
        show({ title: "Couldn't delete — try again", variant: "error" });
      } finally {
        setDeletingPhotoId(null);
      }
    },
    [confirmingDeleteId, show, fetchPhotos]
  );

  const photosNudge = useMemo(() => {
    if (skinPhotos.length === 0) return "";
    const days = daysSince(skinPhotos[0].date);
    return days >= 7 ? `Last photo ${days} day${days === 1 ? "" : "s"} ago` : "";
  }, [skinPhotos]);

  // Sorted oldest-first for COMPARE so the sheet always reads left→right as
  // before→after, regardless of the order the two were tapped in.
  const compareTargets = useMemo(
    () =>
      skinPhotos
        .filter((p) => selectedIds.includes(p.id))
        .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)),
    [skinPhotos, selectedIds]
  );

  const fetchData = useCallback(() => {
    setLoading(true);
    Promise.all([
      fetch("/api/skincare").then((r) => {
        if (!r.ok) throw new Error("skincare failed");
        return r.json() as Promise<SkincareData>;
      }),
      fetch("/api/cycle").then((r) => r.json()).catch(() => null),
    ])
      .then(([data, cycle]: [SkincareData, { status?: { currentPhase: CyclePhase } } | null]) => {
        if (data.entry) {
          setAmProducts(data.entry.amProducts || []);
          setPmProducts(data.entry.pmProducts || []);
          setSkinNotes(data.entry.skinNotes || "");
          // If AM isn't done yet, open the checklist so it's actionable.
          setAmExpanded(!data.entry.amDone);
        } else {
          setAmExpanded(true);
        }
        setHasEntry(!!data.entry);
        setStreaks(data.streaks);
        setCalendar(data.calendar || []);
        if (cycle?.status?.currentPhase) setPhase(cycle.status.currentPhase);
      })
      .catch(() => {
        show({ title: "Couldn't load your routine", sub: "Check your connection", variant: "error" });
      })
      .finally(() => setLoading(false));
  }, [show]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const toggleAM = (product: AMProduct) => {
    haptic();
    setAmProducts((prev) =>
      prev.includes(product) ? prev.filter((p) => p !== product) : [...prev, product]
    );
    setSaved(false);
  };

  const togglePM = (product: PMProduct) => {
    haptic();
    setPmProducts((prev) =>
      prev.includes(product) ? prev.filter((p) => p !== product) : [...prev, product]
    );
    setSaved(false);
  };

  // Done logic mirrors the API/legacy page: a routine is "done" when all its
  // products are checked. pmDone is what day-close reads.
  const amDone = amProducts.length === AM_ROUTINE.length;
  const pmDone = pmProducts.length === PM_ROUTINE.length;

  // Enable Save when anything has been touched away from an all-empty state,
  // or notes exist. (Matches "preserve enable logic": any checked step or notes.)
  const canSave = amProducts.length > 0 || pmProducts.length > 0 || skinNotes.trim() !== "";

  const handleSave = async () => {
    if (!canSave) return;
    haptic();
    setSaving(true);
    setSaved(false);
    try {
      const r = await fetch("/api/skincare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amProducts,
          pmProducts,
          amDone,
          pmDone,
          skinNotes,
        }),
      });
      if (!r.ok) throw new Error("save failed");
      setSaved(true);
      setHasEntry(true); // the save just created today's entry
    } catch {
      show({ title: "Couldn't save — try again", variant: "error" });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <main className="min-h-svh px-6 pb-28 pt-14" aria-busy="true">
        <div className="h-3 w-40 rounded-full bg-surface" />
        <div className="mt-3 h-6 w-52 rounded-full bg-surface" />
        <div className="mt-6 h-10 w-full rounded-full bg-surface" />
        <div className="mt-4 space-y-3">
          <div className="h-40 w-full rounded-[22px] bg-surface" />
          <div className="h-20 w-full rounded-[22px] bg-surface" />
          <div className="h-24 w-full rounded-[22px] bg-surface" />
        </div>
      </main>
    );
  }

  const voice = phase ? PHASE_VOICE[phase] : GENERIC_VOICE;
  const monthName = new Date().toLocaleDateString("en-US", { month: "long" });

  // Month dots straight from calendar[]: both → full, partial → half, none → empty.
  const bothDays = calendar.filter((d) => d.status === "both").length;
  const partialDays = calendar.filter((d) => d.status === "partial").length;
  const skippedDays = calendar.filter((d) => d.status === "none").length;
  const dotsCaption =
    calendar.length === 0
      ? "No routines logged yet this month."
      : `both routines ${bothDays} days · one routine ${partialDays} · skipped ${skippedDays}`;

  const capsLabel = pmDone ? "Skin · all done" : "Skin · PM routine open";

  return (
    <main className="min-h-svh px-6 pb-28 pt-14">
      {/* Header: caps label + Bricolage title */}
      <motion.header {...riseIn(0)}>
        <div className="caps-label">{capsLabel}</div>
        <h1 className="mt-1.5 font-display text-[23px] font-semibold tracking-[-0.01em]">
          Tonight&apos;s routine
        </h1>
      </motion.header>

      {/* Voice line — quiet grey, one bold phrase (cycle × skin preview) */}
      <motion.p {...riseIn(1)} className="mt-2.5 text-[13.5px] leading-[1.55] text-text-subtle">
        {voice.text}
        <b className="font-semibold text-text-primary">{voice.emphasis}</b>
        {voice.tail}
      </motion.p>

      {/* First visit today — quiet framing above the form; only after a successful
          load confirmed the day is empty, gone once an entry exists */}
      {hasEntry === false && (
        <p className="mt-2.5 text-[13.5px] leading-[1.55] text-text-subtle">
          Nothing logged yet — tick what you do tonight.
        </p>
      )}

      {/* PM routine — THE HERO. Circular checkboxes; ticking marks the product done. */}
      <motion.div {...riseIn(2)} className="mt-4">
        <Card>
          <div className="flex items-center justify-between">
            <CardLabel>PM · tonight</CardLabel>
            <span className="text-[11px] text-text-subtle tnum">
              {pmProducts.length}/{PM_ROUTINE.length}
            </span>
          </div>
          <div className="mt-3 flex flex-col gap-1">
            {PM_ROUTINE.map(({ product, label }) => {
              const checked = pmProducts.includes(product);
              return (
                <motion.button
                  key={product}
                  type="button"
                  {...pressTo(0.98)}
                  onClick={() => togglePM(product)}
                  aria-pressed={checked}
                  className="flex items-center gap-3 rounded-xl py-2.5 text-left"
                >
                  <span
                    className={cn(
                      "flex h-[22px] w-[22px] flex-none items-center justify-center rounded-full border-[1.5px] transition-colors",
                      checked ? "border-good bg-good text-bg" : "border-border text-transparent"
                    )}
                  >
                    <IconCheck size={12} strokeWidth={3.4} />
                  </span>
                  <span
                    className={cn(
                      "text-[13.5px] transition-colors",
                      checked ? "text-text-subtle line-through" : "text-text-primary"
                    )}
                  >
                    {label}
                  </span>
                </motion.button>
              );
            })}
          </div>
        </Card>
      </motion.div>

      {/* AM card — collapsed done-state, or an expandable checklist if not done. */}
      <motion.div {...riseIn(3)} className="mt-4">
        <Card>
          <button
            type="button"
            onClick={() => { haptic(); setAmExpanded((v) => !v); }}
            className="flex w-full items-center justify-between text-left"
            aria-expanded={amExpanded}
          >
            <CardLabel>{amDone ? "AM · done" : `AM · ${amProducts.length}/${AM_ROUTINE.length}`}</CardLabel>
            <motion.span
              animate={{ rotate: amExpanded ? 90 : 0 }}
              transition={{ duration: 0.18 }}
              className="text-text-subtle"
            >
              <IconChevronRight size={16} />
            </motion.span>
          </button>

          {/* Done + collapsed → quiet green-tick summary (no re-toggling needed). */}
          {amDone && !amExpanded && (
            <div className="mt-3 flex flex-col gap-2">
              {AM_ROUTINE.map(({ product, label }) => (
                <div key={product} className="flex items-center gap-3 text-[13px] text-text-subtle line-through">
                  <span className="flex h-[18px] w-[18px] flex-none items-center justify-center rounded-full bg-good text-bg">
                    <IconCheck size={11} strokeWidth={3.6} />
                  </span>
                  {label}
                </div>
              ))}
            </div>
          )}

          {/* Expanded → interactive checklist (also used when not yet done). */}
          <AnimatePresence initial={false}>
            {amExpanded && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.2 }}
                className="overflow-hidden"
              >
                <div className="mt-3 flex flex-col gap-1">
                  {AM_ROUTINE.map(({ product, label }) => {
                    const checked = amProducts.includes(product);
                    return (
                      <motion.button
                        key={product}
                        type="button"
                        {...pressTo(0.98)}
                        onClick={() => toggleAM(product)}
                        aria-pressed={checked}
                        className="flex items-center gap-3 rounded-xl py-2.5 text-left"
                      >
                        <span
                          className={cn(
                            "flex h-[22px] w-[22px] flex-none items-center justify-center rounded-full border-[1.5px] transition-colors",
                            checked ? "border-good bg-good text-bg" : "border-border text-transparent"
                          )}
                        >
                          <IconCheck size={12} strokeWidth={3.4} />
                        </span>
                        <span
                          className={cn(
                            "text-[13.5px] transition-colors",
                            checked ? "text-text-subtle line-through" : "text-text-primary"
                          )}
                        >
                          {label}
                        </span>
                      </motion.button>
                    );
                  })}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </Card>
      </motion.div>

      {/* Month dots — adherence at a glance from calendar[]. */}
      <motion.div {...riseIn(4)} className="mt-4">
        <Card>
          <div className="flex items-center justify-between">
            <CardLabel>{monthName}</CardLabel>
            <span className="text-[11px] text-text-subtle tnum">
              {streaks.pmStreak > 0 ? `${streaks.pmStreak}-day PM streak` : "—"}
            </span>
          </div>
          {calendar.length > 0 ? (
            <div className="mt-3 grid grid-cols-[repeat(14,1fr)] gap-[5px]">
              {calendar.map((d) => (
                <span
                  key={d.date}
                  title={d.date}
                  className={cn(
                    "aspect-square rounded-full",
                    d.status === "both"
                      ? "bg-accent"
                      : d.status === "partial"
                      ? "bg-text-subtle/60"
                      : "border border-border"
                  )}
                />
              ))}
            </div>
          ) : (
            <p className="mt-3 text-[12.5px] text-text-subtle">
              Log a routine to start your month.
            </p>
          )}
          <p className="mt-2 text-[11.5px] text-text-subtle">{dotsCaption}</p>
        </Card>
      </motion.div>

      {/* Skin notes — small field. */}
      <motion.div {...riseIn(5)} className="mt-4">
        <Card>
          <CardLabel>Skin notes</CardLabel>
          <textarea
            value={skinNotes}
            onChange={(e) => { setSkinNotes(e.target.value); setSaved(false); }}
            placeholder="Any breakouts, irritation, or changes…"
            rows={2}
            className="mt-2 block w-full resize-none bg-transparent text-[13.5px] leading-[1.55] text-text-primary placeholder:text-text-subtle focus:outline-none"
          />
        </Card>
      </motion.div>

      {/* Save */}
      <motion.div {...riseIn(6)} className="mt-4">
        <motion.button
          type="button"
          {...pressTo(0.98)}
          onClick={handleSave}
          disabled={saving || !canSave}
          className={cn(
            "w-full rounded-2xl px-4 py-3 text-[13px] font-semibold transition-colors disabled:opacity-50",
            saved ? "bg-status-green text-accent-ink" : "bg-accent text-accent-ink"
          )}
        >
          {saving ? "Saving…" : saved ? "Saved" : "Save routine"}
        </motion.button>
      </motion.div>

      {/* Secondary: collapsed PHOTOS — capture, timeline, two-photo compare,
          staleness nudge. Renders ONLY when the backend has a Skin Photos
          store configured (GET's `configured` flag): an unconfigured
          self-host install gets no header, no capture button, nothing —
          there's no setup toast to answer because there's no affordance to
          tap in the first place. */}
      {photosConfigured && (
        <motion.div {...riseIn(7)} className="mt-4">
          <button
            type="button"
            onClick={() => {
              haptic();
              // Collapsing the fold must disarm everything inside it — the
              // same "armed delete + stale selection survive a collapse"
              // lesson as cycle's HISTORY fold (app/cycle/page.tsx, commit
              // 51090ed). Edit mode is reset here too (unlike on a plain
              // refetch — see fetchPhotos) since closing the fold is a
              // clean, deliberate exit, not an in-place list update.
              if (photosOpen) {
                setPhotoEditMode(false);
                setConfirmingDeleteId(null);
                setSelectedIds([]);
              }
              setPhotosOpen((o) => !o);
            }}
            className="flex w-full items-center justify-between py-2"
            aria-expanded={photosOpen}
          >
            <span className="caps-label">Photos</span>
            <motion.span animate={{ rotate: photosOpen ? 90 : 0 }} className="text-text-subtle">
              <IconChevronRight size={16} />
            </motion.span>
          </button>

          <AnimatePresence initial={false}>
            {photosOpen && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                className="overflow-hidden"
              >
                <div className="space-y-3 pt-1">
                  {/* Capture — "Take photo" opens the front camera directly
                      (capture="user", matching a progress-photo selfie
                      angle); "Choose from gallery" omits capture so the OS
                      picker offers the full photo library instead. */}
                  <div className="flex items-center gap-2">
                    <motion.button
                      type="button"
                      {...pressTo(0.98)}
                      disabled={uploadingPhoto}
                      onClick={() => { haptic(); cameraInputRef.current?.click(); }}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-accent px-3.5 py-2.5 text-[12.5px] font-semibold text-accent-ink disabled:opacity-50"
                    >
                      <IconCamera size={14} />
                      Take photo
                    </motion.button>
                    <button
                      type="button"
                      disabled={uploadingPhoto}
                      onClick={() => { haptic(); galleryInputRef.current?.click(); }}
                      className="flex-1 rounded-2xl border border-border px-3.5 py-2.5 text-center text-[12.5px] font-semibold disabled:opacity-50"
                    >
                      Choose from gallery
                    </button>
                  </div>
                  <input
                    ref={cameraInputRef}
                    type="file"
                    accept="image/*"
                    capture="user"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (file) void handlePhotoUpload(file);
                    }}
                  />
                  <input
                    ref={galleryInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (file) void handlePhotoUpload(file);
                    }}
                  />

                  {/* A simple in-place row, not the toast-progress idiom
                      components/log-sheet.tsx's handlePhoto uses: that
                      idiom exists because log-sheet closes its Sheet before
                      the analyze call starts and needs a toast to survive
                      the close. This fold stays open through the whole
                      upload, so a row inside it is the more direct signal. */}
                  {uploadingPhoto && (
                    <p className="text-[12px] text-text-subtle">Uploading…</p>
                  )}

                  {skinPhotos.length === 0 ? (
                    <p className="text-[12.5px] leading-[1.55] text-text-subtle">
                      Take your first progress photo.
                    </p>
                  ) : (
                    <>
                      <div className="flex items-center justify-between">
                        {photosNudge ? (
                          <p className="text-[12px] text-text-subtle">{photosNudge}</p>
                        ) : (
                          <span />
                        )}
                        <button
                          type="button"
                          aria-pressed={photoEditMode}
                          onClick={() => {
                            haptic();
                            setPhotoEditMode((e) => !e);
                            setConfirmingDeleteId(null);
                            setSelectedIds([]);
                          }}
                          className="caps-label"
                        >
                          {photoEditMode ? "Done" : "Edit"}
                        </button>
                      </div>
                      <PhotoGrid
                        photos={skinPhotos}
                        editMode={photoEditMode}
                        selectedIds={selectedIds}
                        confirmingDeleteId={confirmingDeleteId}
                        deletingId={deletingPhotoId}
                        onToggleSelect={togglePhotoSelect}
                        onDeleteTap={handleDeletePhotoTap}
                        onImgError={handlePhotoImgError}
                        formatDate={formatShortDate}
                      />
                    </>
                  )}

                  <p className="text-[11px] leading-[1.5] text-text-subtle">
                    Stored privately in your Notion workspace.
                  </p>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      )}

      {/* COMPARE — selecting exactly two photos opens this Sheet. Tap
          outside (the Sheet's own backdrop onClick→onClose) both closes it
          AND clears the selection: a persisted 2-selection would reopen the
          sheet the instant photosOpen next renders. */}
      <Sheet
        open={compareTargets.length === 2}
        onClose={() => setSelectedIds([])}
        label="Compare progress photos"
      >
        <div className="flex gap-3">
          {compareTargets.map((photo) => (
            <div key={photo.id} className="flex-1">
              {/* eslint-disable-next-line @next/next/no-img-element -- see photo-grid.tsx's comment on signed, ephemeral, cross-backend URLs */}
              <img
                src={photo.url}
                alt={`Progress photo, ${formatShortDate(photo.date)}`}
                onError={handlePhotoImgError}
                className="aspect-square w-full rounded-2xl object-cover"
              />
              <p className="mt-1.5 text-center text-[11.5px] text-text-subtle">
                {formatShortDate(photo.date)}
              </p>
            </div>
          ))}
        </div>
      </Sheet>
    </main>
  );
}
