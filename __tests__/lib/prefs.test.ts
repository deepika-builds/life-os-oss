import { describe, it, expect, vi, afterEach } from "vitest";
import { prefersReducedMotion, setReduceMotion, MOTION_STORAGE_KEY } from "@/lib/prefs";

/**
 * The prefs module reads the global `window`/`localStorage`. The vitest env is
 * "node" (neither exists by default), so each case stubs them explicitly and
 * afterEach clears the stubs — an absent window then reads as SSR.
 */
function setup(opts: { osReduce?: boolean; stored?: string | null; storageThrows?: boolean } = {}) {
  const { osReduce = false, stored = null, storageThrows = false } = opts;
  const store: Record<string, string> = {};
  if (stored !== null) store[MOTION_STORAGE_KEY] = stored;
  const localStorageMock = storageThrows
    ? {
        getItem: () => {
          throw new Error("blocked");
        },
        setItem: () => {
          throw new Error("blocked");
        },
        removeItem: () => {
          throw new Error("blocked");
        },
      }
    : {
        getItem: (k: string) => (k in store ? store[k] : null),
        setItem: (k: string, v: string) => {
          store[k] = v;
        },
        removeItem: (k: string) => {
          delete store[k];
        },
      };
  vi.stubGlobal("localStorage", localStorageMock);
  vi.stubGlobal("window", {
    matchMedia: (media: string) => ({ matches: osReduce, media }),
    localStorage: localStorageMock,
  });
  return { store };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("prefersReducedMotion", () => {
  it("returns true when the OS prefers reduced motion (manual pref off)", () => {
    setup({ osReduce: true, stored: null });
    expect(prefersReducedMotion()).toBe(true);
  });

  it("returns true when the manual pref is on (OS off)", () => {
    setup({ osReduce: false, stored: "on" });
    expect(prefersReducedMotion()).toBe(true);
  });

  it("returns false when both the OS and the manual pref are off", () => {
    setup({ osReduce: false, stored: null });
    expect(prefersReducedMotion()).toBe(false);
  });

  it("returns true when both are on", () => {
    setup({ osReduce: true, stored: "on" });
    expect(prefersReducedMotion()).toBe(true);
  });

  it("is SSR-safe: returns false when there is no window", () => {
    vi.stubGlobal("window", undefined);
    expect(prefersReducedMotion()).toBe(false);
  });

  it("falls back to matchMedia when storage is blocked (OS on → true)", () => {
    setup({ osReduce: true, storageThrows: true });
    expect(prefersReducedMotion()).toBe(true);
  });

  it("falls back to matchMedia when storage is blocked (OS off → false)", () => {
    setup({ osReduce: false, storageThrows: true });
    expect(prefersReducedMotion()).toBe(false);
  });
});

describe("setReduceMotion", () => {
  it("writes 'on' when enabling", () => {
    const { store } = setup();
    setReduceMotion(true);
    expect(store[MOTION_STORAGE_KEY]).toBe("on");
  });

  it("removes the key when disabling", () => {
    const { store } = setup({ stored: "on" });
    setReduceMotion(false);
    expect(MOTION_STORAGE_KEY in store).toBe(false);
  });

  it("swallows storage errors", () => {
    setup({ storageThrows: true });
    expect(() => setReduceMotion(true)).not.toThrow();
    expect(() => setReduceMotion(false)).not.toThrow();
  });

  it("exposes a stable storage key", () => {
    expect(MOTION_STORAGE_KEY).toBe("lifeos-reduce-motion");
  });
});
