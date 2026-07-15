import { describe, it, expect, beforeEach, vi } from "vitest";
import { enqueueWrite, listQueued, replayQueue, type QueuedWrite } from "@/lib/offline-queue";
import type { NutrientValues } from "@/lib/types";

// ── fake Storage (in-memory, mirrors the DOM Storage interface) ────────────
function fakeStorage(): Storage {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => map.clear(),
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
  } as Storage;
}

const nutrients = (calories = 100): NutrientValues => ({
  calories, protein: 4, carbs: 10, fat: 2, fiber: 1, sugar: 1, saturatedFat: 0.5,
  iron: 1, zinc: 0.5, magnesium: 10, calcium: 10, b12: 0, vitaminD: 0, folate: 5,
  potassium: 50, sodium: 100,
});

const write = (over: Partial<Omit<QueuedWrite, "id" | "queuedAt">> = {}): Omit<QueuedWrite, "id" | "queuedAt"> => ({
  method: "POST",
  url: "/api/nutrition/log",
  body: { date: "2026-07-08" },
  meta: { date: "2026-07-08", mealType: "Lunch", items: [{ name: "Dal", nutrients: nutrients(200) }] },
  ...over,
});

describe("enqueueWrite / listQueued", () => {
  let storage: Storage;
  beforeEach(() => {
    storage = fakeStorage();
  });

  it("round-trips an enqueued write", () => {
    const entry = enqueueWrite(write(), 1000, storage);
    expect(entry.id).toBeTruthy();
    expect(entry.queuedAt).toBe(1000);
    const all = listQueued(undefined, storage);
    expect(all).toHaveLength(1);
    expect(all[0]).toEqual(entry);
  });

  it("filters by date", () => {
    enqueueWrite(write({ meta: { date: "2026-07-08" } }), 1, storage);
    enqueueWrite(write({ meta: { date: "2026-07-09" } }), 2, storage);
    expect(listQueued("2026-07-08", storage)).toHaveLength(1);
    expect(listQueued("2026-07-09", storage)).toHaveLength(1);
    expect(listQueued(undefined, storage)).toHaveLength(2);
  });

  it("does not crash when storage throws", () => {
    const throwing: Storage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => {},
      clear: () => {},
      key: () => null,
      length: 0,
    } as Storage;
    expect(() => enqueueWrite(write(), 1, throwing)).not.toThrow();
    expect(listQueued(undefined, throwing)).toEqual([]);
  });
});

describe("replayQueue", () => {
  let storage: Storage;
  beforeEach(() => {
    storage = fakeStorage();
  });

  it("replays entries FIFO, calling the fetcher in enqueue order", async () => {
    enqueueWrite(write({ url: "/a" }), 1, storage);
    enqueueWrite(write({ url: "/b" }), 2, storage);
    enqueueWrite(write({ url: "/c" }), 3, storage);
    const calls: string[] = [];
    const fetcher = vi.fn(async (url: RequestInfo | URL) => {
      calls.push(String(url));
      return new Response(null, { status: 200 });
    });
    const result = await replayQueue(fetcher as unknown as typeof fetch, storage);
    expect(calls).toEqual(["/a", "/b", "/c"]);
    expect(result).toEqual({ replayed: 3, dropped: 0, remaining: 0, replayedTempIds: [], droppedTempIds: [] });
    expect(listQueued(undefined, storage)).toEqual([]);
  });

  it("separates replayed vs dropped POST tempIds", async () => {
    enqueueWrite(
      write({ url: "/a", meta: { date: "2026-07-08", tempIds: ["tmp-1", "tmp-2"] } }),
      1,
      storage
    );
    enqueueWrite(
      { method: "DELETE", url: "/b", meta: { date: "2026-07-08" } }, // DELETE — no tempIds
      2,
      storage
    );
    enqueueWrite(
      write({ url: "/c", meta: { date: "2026-07-08", tempIds: ["tmp-3"] } }),
      3,
      storage
    );
    const fetcher = vi.fn(async (url: RequestInfo | URL) =>
      // /c is rejected by the server → dropped; its tempIds surface in
      // droppedTempIds (rollback signal), NOT replayedTempIds.
      new Response(null, { status: String(url) === "/c" ? 500 : 200 })
    );
    const result = await replayQueue(fetcher as unknown as typeof fetch, storage);
    expect(result).toEqual({
      replayed: 2,
      dropped: 1,
      remaining: 0,
      replayedTempIds: ["tmp-1", "tmp-2"],
      droppedTempIds: ["tmp-3"],
    });
  });

  it("stops on a network error (thrown fetch) and leaves the remainder queued", async () => {
    enqueueWrite(write({ url: "/a" }), 1, storage);
    enqueueWrite(write({ url: "/b" }), 2, storage);
    enqueueWrite(write({ url: "/c" }), 3, storage);
    const fetcher = vi.fn(async (url: RequestInfo | URL) => {
      if (String(url) === "/b") throw new TypeError("network error");
      return new Response(null, { status: 200 });
    });
    const result = await replayQueue(fetcher as unknown as typeof fetch, storage);
    expect(result).toEqual({ replayed: 1, dropped: 0, remaining: 2, replayedTempIds: [], droppedTempIds: [] });
    const remaining = listQueued(undefined, storage);
    expect(remaining.map((q) => q.url)).toEqual(["/b", "/c"]);
    expect(fetcher).toHaveBeenCalledTimes(2); // never reached /c
  });

  it("drops entries the server rejects (4xx/5xx) and keeps counting", async () => {
    enqueueWrite(write({ url: "/a" }), 1, storage);
    enqueueWrite(write({ url: "/b" }), 2, storage);
    const fetcher = vi.fn(async (url: RequestInfo | URL) => {
      if (String(url) === "/a") return new Response(null, { status: 500 });
      return new Response(null, { status: 200 });
    });
    const result = await replayQueue(fetcher as unknown as typeof fetch, storage);
    expect(result).toEqual({ replayed: 1, dropped: 1, remaining: 0, replayedTempIds: [], droppedTempIds: [] });
    expect(listQueued(undefined, storage)).toEqual([]);
  });

  it("does not erase a write enqueued mid-replay (concurrent enqueue survives)", async () => {
    enqueueWrite(write({ url: "/a" }), 1, storage);
    enqueueWrite(write({ url: "/b" }), 2, storage);
    const fetcher = vi.fn(async (url: RequestInfo | URL) => {
      if (String(url) === "/a") {
        // Simulate a write landing WHILE this fetch is in flight — e.g. the
        // user logs a meal (fetch throws → enqueue) mid-replay. A snapshot
        // write after this entry finishes must not clobber it.
        enqueueWrite(write({ url: "/new" }), 5, storage);
      }
      return new Response(null, { status: 200 });
    });
    const result = await replayQueue(fetcher as unknown as typeof fetch, storage);
    expect(result.replayed).toBe(2);
    expect(result.dropped).toBe(0);
    const remaining = listQueued(undefined, storage);
    expect(remaining.map((q) => q.url)).toEqual(["/new"]);
    expect(result.remaining).toBe(1);
  });

  it("leaves a thrown-fetch entry's tempIds out of both replayed and dropped sets", async () => {
    enqueueWrite(
      write({ url: "/a", meta: { date: "2026-07-08", tempIds: ["tmp-1"] } }),
      1,
      storage
    );
    const fetcher = vi.fn(async () => {
      throw new TypeError("network error");
    });
    const result = await replayQueue(fetcher as unknown as typeof fetch, storage);
    expect(result.replayedTempIds).toEqual([]);
    expect(result.droppedTempIds).toEqual([]);
    expect(result.remaining).toBe(1);
    const remaining = listQueued(undefined, storage);
    expect(remaining).toHaveLength(1);
    expect(remaining[0].meta.tempIds).toEqual(["tmp-1"]);
  });

  it("guards against concurrent replays — a second call while one is in-flight is a no-op", async () => {
    enqueueWrite(write({ url: "/a" }), 1, storage);
    let resolveFetch!: (r: Response) => void;
    const fetcher = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        })
    );
    const first = replayQueue(fetcher as unknown as typeof fetch, storage);
    const second = await replayQueue(fetcher as unknown as typeof fetch, storage);
    expect(second).toEqual({ replayed: 0, dropped: 0, remaining: 1, replayedTempIds: [], droppedTempIds: [] });
    expect(fetcher).toHaveBeenCalledTimes(1); // second call never invoked the fetcher
    resolveFetch(new Response(null, { status: 200 }));
    const firstResult = await first;
    expect(firstResult).toEqual({ replayed: 1, dropped: 0, remaining: 0, replayedTempIds: [], droppedTempIds: [] });
  });
});
