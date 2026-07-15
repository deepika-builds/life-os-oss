"use client";

import { motion } from "framer-motion";
import { cn } from "@/lib/cn";
import { pressTo, haptic } from "@/lib/motion";
import { IconX } from "@/components/icons";
import type { SkinPhoto } from "@/lib/types";

interface PhotoGridProps {
  /** Newest-first, as returned by GET /api/skin-photos. */
  photos: SkinPhoto[];
  /** Edit mode (from the header's Edit/Done toggle) swaps tap-to-select for
   * tap-to-arm-delete — a thumbnail can only do one job at a time. */
  editMode: boolean;
  /** Up to 2 ids, for the COMPARE sheet. Ignored while editMode is on. */
  selectedIds: string[];
  /** The single photo id currently armed for two-tap delete, or null. */
  confirmingDeleteId: string | null;
  /** The single photo id with an in-flight DELETE request, or null. */
  deletingId: string | null;
  onToggleSelect: (id: string) => void;
  onDeleteTap: (photo: SkinPhoto) => void;
  /** Fired on the first broken-image load in the grid (see the page's
   * single-refetch guard) — no id needed, this is a whole-list concern. */
  onImgError: () => void;
  formatDate: (iso: string) => string;
}

/**
 * Presentational thumbnail grid — no fetching, no routes. All list mutation
 * (select/arm/delete/refetch) is owned by app/skincare/page.tsx and threaded
 * down as callbacks, same split as ComboRow in components/log-sheet.tsx.
 */
export function PhotoGrid({
  photos,
  editMode,
  selectedIds,
  confirmingDeleteId,
  deletingId,
  onToggleSelect,
  onDeleteTap,
  onImgError,
  formatDate,
}: PhotoGridProps) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {photos.map((photo) => {
        const selected = selectedIds.includes(photo.id);
        const armed = confirmingDeleteId === photo.id;
        const deleting = deletingId === photo.id;
        return (
          <div key={photo.id} className="relative">
            <motion.button
              type="button"
              {...pressTo(0.97)}
              onTapStart={() => haptic()}
              // Edit mode repurposes the thumbnail: the tap target for
              // select-for-compare is disabled so the ✕ badge is the only
              // way to act on a photo while editing (mirrors ComboRow's
              // `disabled={disabled || editing}`).
              disabled={editMode || deleting}
              onClick={() => onToggleSelect(photo.id)}
              aria-pressed={selected}
              aria-label={`Progress photo, ${formatDate(photo.date)}`}
              className={cn(
                "block aspect-square w-full overflow-hidden rounded-2xl border-[1.5px] transition-colors disabled:opacity-60",
                selected ? "border-accent" : "border-border"
              )}
            >
              {/* Signed URLs from Notion/Supabase — expire ~1h after mint,
                  never persisted, and their host isn't known ahead of time
                  (self-host vs. hosted), so next/image's static remote-
                  pattern allowlist doesn't fit. A plain <img> is correct
                  here despite the no-img-element lint warning. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={photo.url}
                alt={`Progress photo, ${formatDate(photo.date)}`}
                onError={onImgError}
                className="h-full w-full object-cover"
              />
            </motion.button>

            <span
              className={cn(
                "mt-1 block text-center text-[9px] font-semibold uppercase tracking-[0.1em]",
                armed ? "text-danger" : "text-text-subtle"
              )}
            >
              {armed ? "Tap again" : formatDate(photo.date)}
            </span>

            {editMode && (
              <button
                type="button"
                aria-label={
                  armed
                    ? `Confirm delete photo from ${formatDate(photo.date)}`
                    : `Delete photo from ${formatDate(photo.date)}`
                }
                disabled={deleting}
                onClick={() => onDeleteTap(photo)}
                className={cn(
                  "absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full border transition-colors disabled:opacity-50",
                  armed
                    ? "border-danger bg-danger text-white"
                    : "border-border bg-bg text-text-subtle"
                )}
              >
                <IconX size={12} strokeWidth={3} />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
