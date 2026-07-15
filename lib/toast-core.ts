export interface Toast {
  id: string;
  title: string;
  sub?: string;
  /** Label for the action button (e.g. "Undo"); shown only if onAction is set by the UI layer. */
  actionLabel?: string;
  /** Auto-dismiss window once VISIBLE. Undo toasts use 5000 (design spec §5.2). */
  durationMs?: number;
  /** Visual treatment. Defaults to "success" (green check disc). "error" renders a red X disc. */
  variant?: "success" | "error";
}

export interface ToastState {
  /** Visible toasts (max MAX_VISIBLE). */
  toasts: Toast[];
  /** Overflow waiting for a visible slot; their dismiss timers must not start until promoted. */
  queue: Toast[];
}

export type ToastAction =
  | { type: "push"; toast: Toast }
  | { type: "dismiss"; id: string };

export const MAX_VISIBLE = 2;

export function toastReducer(state: ToastState, action: ToastAction): ToastState {
  switch (action.type) {
    case "push": {
      if (state.toasts.length < MAX_VISIBLE) {
        return { ...state, toasts: [...state.toasts, action.toast] };
      }
      return { ...state, queue: [...state.queue, action.toast] };
    }
    case "dismiss": {
      if (state.toasts.some((t) => t.id === action.id)) {
        const toasts = state.toasts.filter((t) => t.id !== action.id);
        const [next, ...rest] = state.queue;
        return next ? { toasts: [...toasts, next], queue: rest } : { toasts, queue: state.queue };
      }
      if (state.queue.some((t) => t.id === action.id)) {
        return { ...state, queue: state.queue.filter((t) => t.id !== action.id) };
      }
      return state; // unknown id — same reference (render bail-out)
    }
  }
}
