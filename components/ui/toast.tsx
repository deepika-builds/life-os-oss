"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { SPRING } from "@/lib/motion";
import { toastReducer, type Toast } from "@/lib/toast-core";
import { IconCheck, IconX } from "@/components/icons";

interface ToastApi {
  /** Returns the toast id (for programmatic dismiss). */
  show: (t: Omit<Toast, "id"> & { onAction?: () => void }) => string;
  dismiss: (id: string) => void;
}

const ToastContext = createContext<ToastApi>({
  show: () => {
    if (process.env.NODE_ENV !== "production") {
      console.warn("useToast called outside <ToastProvider>");
    }
    return "";
  },
  dismiss: () => {},
});
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(toastReducer, { toasts: [], queue: [] });
  const actions = useRef(new Map<string, () => void>());
  const durations = useRef(new Map<string, number>());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const hovered = useRef(new Set<string>());
  const focused = useRef(new Set<string>());
  /**
   * Tracks the set of ids currently in state.toasts (the "visible" slot).
   * Used by `resume` to guard against restarting timers for toasts that have
   * already been dismissed or are still queued — cleaner than checking
   * actions/durations which may be absent for plain toasts.
   */
  const live = useRef(new Set<string>());

  const dismiss = useCallback((id: string) => {
    dispatch({ type: "dismiss", id });
    live.current.delete(id);
    actions.current.delete(id);
    durations.current.delete(id);
    hovered.current.delete(id);
    focused.current.delete(id);
    const timer = timers.current.get(id);
    if (timer) clearTimeout(timer);
    timers.current.delete(id);
  }, []);

  const startTimer = useCallback(
    (id: string) => {
      const t = setTimeout(() => dismiss(id), durations.current.get(id) ?? 5000);
      timers.current.set(id, t);
    },
    [dismiss]
  );

  // A toast's auto-dismiss window starts only once it is VISIBLE (queued toasts wait).
  useEffect(() => {
    // Sync the live set to reflect the current visible toasts.
    live.current = new Set(state.toasts.map((t) => t.id));

    for (const t of state.toasts) {
      if (
        !timers.current.has(t.id) &&
        !hovered.current.has(t.id) &&
        !focused.current.has(t.id)
      )
        startTimer(t.id);
    }
  }, [state.toasts, startTimer]);

  // Defensive: clear all timers if the provider ever unmounts (tests, storybook).
  useEffect(() => {
    const t = timers.current;
    return () => t.forEach(clearTimeout);
  }, []);

  // WCAG 2.2.1: pause the window on hover/focus, restart in full on leave/blur.
  const stopTimer = useCallback((id: string) => {
    const timer = timers.current.get(id);
    if (timer) clearTimeout(timer);
    timers.current.delete(id);
  }, []);

  const pauseFrom = useCallback(
    (set: Set<string>, id: string) => {
      set.add(id);
      stopTimer(id);
    },
    [stopTimer]
  );

  const resumeFrom = useCallback(
    (set: Set<string>, id: string) => {
      if (!set.delete(id)) return;
      if (hovered.current.has(id) || focused.current.has(id)) return;
      if (live.current.has(id)) startTimer(id);
    },
    [startTimer]
  );

  const show = useCallback<ToastApi["show"]>(
    ({ onAction, ...t }) => {
      const id = `t${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      if (onAction) actions.current.set(id, onAction);
      if (t.durationMs) durations.current.set(id, t.durationMs);
      dispatch({ type: "push", toast: { id, ...t } });
      return id;
    },
    []
  );

  const api = useMemo(() => ({ show, dismiss }), [show, dismiss]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      {/* z-scale: nav 50 < voice sheet 60/61 < toasts 70 (error toasts must clear the sheet). */}
      <div
        role="status"
        aria-live="polite"
        aria-atomic="false"
        className="fixed inset-x-4 bottom-[calc(6rem+env(safe-area-inset-bottom))] z-[70] flex flex-col gap-2 pointer-events-none"
      >
        <AnimatePresence>
          {state.toasts.map((t) => (
            <motion.div
              key={t.id}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8, pointerEvents: "none" }}
              transition={SPRING}
              onMouseEnter={() => pauseFrom(hovered.current, t.id)}
              onMouseLeave={() => resumeFrom(hovered.current, t.id)}
              onFocusCapture={() => pauseFrom(focused.current, t.id)}
              onBlurCapture={() => resumeFrom(focused.current, t.id)}
              className="pointer-events-auto flex items-center gap-3 rounded-2xl border border-border bg-elevated px-4 py-3 shadow-float"
            >
              {t.variant === "error" ? (
                <span className="flex h-6 w-6 flex-none items-center justify-center rounded-full bg-status-red/15 text-status-red">
                  <IconX size={11} strokeWidth={3.4} />
                </span>
              ) : (
                <span className="flex h-6 w-6 flex-none items-center justify-center rounded-full bg-good-tint text-good">
                  <IconCheck size={11} strokeWidth={3.4} />
                </span>
              )}
              <span className="min-w-0">
                <span className="block text-[12.5px] font-semibold">{t.title}</span>
                {t.sub && <span className="block text-[11px] text-text-subtle tnum">{t.sub}</span>}
              </span>
              {t.actionLabel && (
                <button
                  type="button"
                  className="ml-auto text-[12px] font-semibold underline underline-offset-[3px]"
                  onClick={() => {
                    const action = actions.current.get(t.id);
                    try {
                      action?.();
                    } finally {
                      dismiss(t.id);
                    }
                  }}
                >
                  {t.actionLabel}
                </button>
              )}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}
