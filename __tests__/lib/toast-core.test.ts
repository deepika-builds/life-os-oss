import { describe, it, expect } from "vitest";
import { toastReducer, MAX_VISIBLE, type ToastState } from "@/lib/toast-core";

const empty: ToastState = { toasts: [], queue: [] };
const push = (s: ToastState, id: string): ToastState =>
  toastReducer(s, { type: "push", toast: { id, title: id } });

describe("toastReducer", () => {
  it("pushes visible toasts up to the cap", () => {
    let s = push(empty, "a");
    s = push(s, "b");
    expect(s.toasts.map((t) => t.id)).toEqual(["a", "b"]);
    expect(s.queue).toEqual([]);
    expect(MAX_VISIBLE).toBe(2);
  });

  it("overflows to the queue instead of dropping (undo window preserved)", () => {
    let s = empty;
    for (const id of ["a", "b", "c"]) s = push(s, id);
    expect(s.toasts.map((t) => t.id)).toEqual(["a", "b"]);
    expect(s.queue.map((t) => t.id)).toEqual(["c"]);
  });

  it("dismissing a visible toast promotes the oldest queued one", () => {
    let s = empty;
    for (const id of ["a", "b", "c", "d"]) s = push(s, id);
    s = toastReducer(s, { type: "dismiss", id: "a" });
    expect(s.toasts.map((t) => t.id)).toEqual(["b", "c"]);
    expect(s.queue.map((t) => t.id)).toEqual(["d"]);
  });

  it("dismisses straight from the queue", () => {
    let s = empty;
    for (const id of ["a", "b", "c"]) s = push(s, id);
    s = toastReducer(s, { type: "dismiss", id: "c" });
    expect(s.toasts.map((t) => t.id)).toEqual(["a", "b"]);
    expect(s.queue).toEqual([]);
  });

  it("dismissing an unknown id returns the same state reference", () => {
    const s1 = push(empty, "a");
    const s2 = toastReducer(s1, { type: "dismiss", id: "nope" });
    expect(s2).toBe(s1);
  });

  it("variant field round-trips through the reducer", () => {
    const s = toastReducer(empty, {
      type: "push",
      toast: { id: "e1", title: "Oops", variant: "error" },
    });
    expect(s.toasts[0].variant).toBe("error");
    const s2 = toastReducer(empty, {
      type: "push",
      toast: { id: "s1", title: "Done", variant: "success" },
    });
    expect(s2.toasts[0].variant).toBe("success");
    // default (no variant) also preserved as undefined
    const s3 = toastReducer(empty, {
      type: "push",
      toast: { id: "d1", title: "Plain" },
    });
    expect(s3.toasts[0].variant).toBeUndefined();
  });
});
