"use client";

import { useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { SPRING } from "@/lib/motion";
import { cn } from "@/lib/cn";

interface SheetProps {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  /** Max height of the panel; defaults to 85svh. */
  className?: string;
  /** Accessible name for the dialog. */
  label: string;
}

/** Bottom sheet — backdrop z-[60], panel z-[61] (toasts ride above at z-[70]). */
export function Sheet({ open, onClose, children, className, label }: SheetProps) {
  // Body scroll lock: prevent page scroll while the sheet is open.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  // Escape key closes the sheet.
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handler);
    return () => {
      document.removeEventListener("keydown", handler);
    };
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-[60] bg-black/30 backdrop-blur-sm"
            aria-hidden
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={label}
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={SPRING}
            className={cn(
              "fixed inset-x-0 bottom-0 z-[61] max-h-[85svh] overflow-y-auto overscroll-contain rounded-t-[28px] bg-elevated px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-float",
              className
            )}
          >
            <div className="mx-auto mb-4 h-1 w-9 rounded-full bg-border" />
            {children}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
