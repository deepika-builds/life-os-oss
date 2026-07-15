import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  cacheGet,
  cacheSet,
  cacheInvalidate,
  cacheInvalidateMatch,
  _setBackendForTests,
} from "@/lib/cache";

// The cache module uses a module-level Map singleton for the self-host (no
// Upstash env) backend. We use a unique "test:" prefix for all keys so tests
// don't collide with each other or with any real runtime data.
//
// `_setBackendForTests(null)` pins every test in this file to the Map
// backend explicitly (rather than relying on the ambient env not having
// UPSTASH_* set), so these tests keep passing even if some other part of the
// suite configures a real/mock backend at module load.

beforeEach(async () => {
  _setBackendForTests(null);
  await cacheInvalidate("test:");
});

describe("cacheGet / cacheSet (Map backend)", () => {
  it("stores and retrieves a value before TTL", async () => {
    await cacheSet("test:greeting", "hello");
    expect(await cacheGet("test:greeting")).toBe("hello");
  });

  it("returns null for a key that was never set", async () => {
    expect(await cacheGet("test:no-such-key")).toBeNull();
  });

  it("overwrites an existing entry", async () => {
    await cacheSet("test:overwrite", "first");
    await cacheSet("test:overwrite", "second");
    expect(await cacheGet("test:overwrite")).toBe("second");
  });

  it("stores objects and arrays", async () => {
    await cacheSet("test:obj", { a: 1, b: [2, 3] });
    expect(await cacheGet("test:obj")).toEqual({ a: 1, b: [2, 3] });
  });

  it("returns null after the TTL has elapsed", async () => {
    vi.useFakeTimers();
    await cacheSet("test:expires", "data", 1_000); // 1 second TTL
    vi.advanceTimersByTime(1_001);
    expect(await cacheGet("test:expires")).toBeNull();
    vi.useRealTimers();
  });

  it("still returns the value just before TTL expires", async () => {
    vi.useFakeTimers();
    await cacheSet("test:nearly-expired", "data", 5_000);
    vi.advanceTimersByTime(4_999);
    expect(await cacheGet("test:nearly-expired")).toBe("data");
    vi.useRealTimers();
  });

  it("uses a default TTL of 60 seconds", async () => {
    vi.useFakeTimers();
    await cacheSet("test:default-ttl", "data"); // no explicit TTL
    vi.advanceTimersByTime(59_999);
    expect(await cacheGet("test:default-ttl")).toBe("data");
    vi.advanceTimersByTime(2); // total: 60_001 ms
    expect(await cacheGet("test:default-ttl")).toBeNull();
    vi.useRealTimers();
  });

  it("deletes the expired entry from the store (no phantom memory)", async () => {
    vi.useFakeTimers();
    await cacheSet("test:clean", "data", 500);
    vi.advanceTimersByTime(600);
    // First get triggers delete; second get should also return null
    await cacheGet("test:clean");
    expect(await cacheGet("test:clean")).toBeNull();
    vi.useRealTimers();
  });
});

describe("cacheInvalidate (Map backend)", () => {
  it("removes all keys that start with the given prefix", async () => {
    await cacheSet("test:food:apple", "apple");
    await cacheSet("test:food:banana", "banana");
    await cacheSet("test:other", "keep");
    await cacheInvalidate("test:food:");
    expect(await cacheGet("test:food:apple")).toBeNull();
    expect(await cacheGet("test:food:banana")).toBeNull();
    expect(await cacheGet("test:other")).toBe("keep");
  });

  it("is a no-op when no keys match the prefix", async () => {
    await cacheSet("test:persist", "value");
    await cacheInvalidate("test:no-match:");
    expect(await cacheGet("test:persist")).toBe("value");
  });

  it("removes multiple keys that share a broader prefix", async () => {
    await cacheSet("test:a", 1);
    await cacheSet("test:b", 2);
    await cacheInvalidate("test:");
    expect(await cacheGet("test:a")).toBeNull();
    expect(await cacheGet("test:b")).toBeNull();
  });

  it("only removes keys with matching prefix, not partial matches", async () => {
    await cacheSet("test:nutrition:2024-01-01", "meals");
    await cacheSet("test:nutrition-profile", "profile");
    await cacheInvalidate("test:nutrition:");
    expect(await cacheGet("test:nutrition:2024-01-01")).toBeNull();
    expect(await cacheGet("test:nutrition-profile")).toBe("profile"); // hyphen not colon
  });
});

describe("cacheInvalidateMatch (Map backend)", () => {
  it("removes only the keys the predicate selects", async () => {
    await cacheSet("test:nutrition:2024-01-01", "day");
    await cacheSet("test:nutrition-range:2024-01-01:2024-01-07", "range");
    await cacheSet("test:nutrition-range:2024-02-01:2024-02-07", "unrelated range");
    await cacheSet("test:food-library", "keep");

    await cacheInvalidateMatch((key) => {
      if (!key.startsWith("test:nutrition-range:")) return false;
      const [, , start, end] = key.split(":");
      return "2024-01-03" >= start && "2024-01-03" <= end;
    });

    expect(await cacheGet("test:nutrition:2024-01-01")).toBe("day");
    expect(await cacheGet("test:nutrition-range:2024-01-01:2024-01-07")).toBeNull();
    expect(await cacheGet("test:nutrition-range:2024-02-01:2024-02-07")).toBe(
      "unrelated range"
    );
    expect(await cacheGet("test:food-library")).toBe("keep");
  });

  it("is a no-op when the predicate matches nothing", async () => {
    await cacheSet("test:keep-me", "value");
    await cacheInvalidateMatch(() => false);
    expect(await cacheGet("test:keep-me")).toBe("value");
  });
});

// ── Upstash backend ──────────────────────────────────────────────────────────
//
// The real @upstash/redis client isn't touched: we hand cache.ts a mock object
// that only implements the handful of methods the module actually calls
// (get/set/scan/del), via the `_setBackendForTests` test hook. This is enough
// to assert both the happy path (correct commands issued, values round-trip)
// and the never-throws guarantee (a rejecting client degrades to a miss/no-op
// instead of propagating).

interface MockRedis {
  get: ReturnType<typeof vi.fn>;
  set: ReturnType<typeof vi.fn>;
  scan: ReturnType<typeof vi.fn>;
  del: ReturnType<typeof vi.fn>;
}

function makeMockRedis(): MockRedis {
  return {
    get: vi.fn(),
    set: vi.fn(),
    scan: vi.fn(),
    del: vi.fn(),
  };
}

describe("cacheGet / cacheSet (Upstash backend)", () => {
  afterEach(() => {
    _setBackendForTests(null);
  });

  it("cacheSet JSON.stringifies the value and passes TTL via px", async () => {
    const redis = makeMockRedis();
    redis.set.mockResolvedValue("OK");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    _setBackendForTests(redis as any);

    await cacheSet("nutrition:2024-01-01", { calories: 500 }, 30_000);

    expect(redis.set).toHaveBeenCalledTimes(1);
    const [key, value, opts] = redis.set.mock.calls[0];
    expect(key).toBe("nutrition:2024-01-01");
    expect(value).toBe(JSON.stringify({ calories: 500 }));
    expect(opts).toEqual({ px: 30_000 });
  });

  it("cacheGet calls redis.get and returns the (auto-deserialized) value", async () => {
    const redis = makeMockRedis();
    redis.get.mockResolvedValue({ calories: 500 });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    _setBackendForTests(redis as any);

    const result = await cacheGet<{ calories: number }>("nutrition:2024-01-01");

    expect(redis.get).toHaveBeenCalledWith("nutrition:2024-01-01");
    expect(result).toEqual({ calories: 500 });
  });

  it("cacheGet returns null on a miss (redis.get resolves null)", async () => {
    const redis = makeMockRedis();
    redis.get.mockResolvedValue(null);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    _setBackendForTests(redis as any);

    expect(await cacheGet("nutrition:missing")).toBeNull();
  });

  it("never throws: cacheGet resolves null when redis.get rejects", async () => {
    const redis = makeMockRedis();
    redis.get.mockRejectedValue(new Error("ECONNRESET"));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    _setBackendForTests(redis as any);
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    await expect(cacheGet("nutrition:2024-01-01")).resolves.toBeNull();

    warnSpy.mockRestore();
  });

  it("never throws: cacheSet resolves (no-op) when redis.set rejects", async () => {
    const redis = makeMockRedis();
    redis.set.mockRejectedValue(new Error("ECONNRESET"));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    _setBackendForTests(redis as any);
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    await expect(cacheSet("nutrition:2024-01-01", { calories: 1 })).resolves.toBeUndefined();

    warnSpy.mockRestore();
  });
});

describe("cacheInvalidate (Upstash backend)", () => {
  afterEach(() => {
    _setBackendForTests(null);
  });

  it("SCANs with a prefix* pattern (count:100), paginating to cursor 0, then DELs matches", async () => {
    const redis = makeMockRedis();
    redis.scan
      .mockResolvedValueOnce(["17", ["food-library"]])
      .mockResolvedValueOnce(["0", ["food-library:extra"]]);
    redis.del.mockResolvedValue(1);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    _setBackendForTests(redis as any);

    await cacheInvalidate("food-library");

    expect(redis.scan).toHaveBeenCalledTimes(2);
    expect(redis.scan).toHaveBeenNthCalledWith(1, "0", {
      match: "food-library*",
      count: 100,
    });
    expect(redis.scan).toHaveBeenNthCalledWith(2, "17", {
      match: "food-library*",
      count: 100,
    });
    expect(redis.del).toHaveBeenNthCalledWith(1, "food-library");
    expect(redis.del).toHaveBeenNthCalledWith(2, "food-library:extra");
  });

  it("skips del when a scan page has no keys", async () => {
    const redis = makeMockRedis();
    redis.scan.mockResolvedValueOnce(["0", []]);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    _setBackendForTests(redis as any);

    await cacheInvalidate("wellness");

    expect(redis.del).not.toHaveBeenCalled();
  });

  it("never throws: resolves (no-op) when redis.scan rejects", async () => {
    const redis = makeMockRedis();
    redis.scan.mockRejectedValue(new Error("ECONNRESET"));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    _setBackendForTests(redis as any);
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    await expect(cacheInvalidate("wellness")).resolves.toBeUndefined();

    warnSpy.mockRestore();
  });
});

describe("cacheInvalidateMatch (Upstash backend)", () => {
  afterEach(() => {
    _setBackendForTests(null);
  });

  it("scopes SCAN to the nutrition namespace and applies the predicate client-side", async () => {
    const redis = makeMockRedis();
    redis.scan.mockResolvedValueOnce([
      "0",
      [
        "nutrition:2024-01-01",
        "nutrition-range:2024-01-01:2024-01-07",
        "nutrition-range:2024-02-01:2024-02-07",
      ],
    ]);
    redis.del.mockResolvedValue(1);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    _setBackendForTests(redis as any);

    await cacheInvalidateMatch((key) => {
      if (!key.startsWith("nutrition-range:")) return false;
      const [, start, end] = key.split(":");
      return "2024-01-01" >= start && "2024-01-01" <= end;
    });

    expect(redis.scan).toHaveBeenCalledWith("0", {
      match: "nutrition*",
      count: 100,
    });
    expect(redis.del).toHaveBeenCalledTimes(1);
    expect(redis.del).toHaveBeenCalledWith("nutrition-range:2024-01-01:2024-01-07");
  });

  it("never throws: resolves (no-op) when redis.del rejects", async () => {
    const redis = makeMockRedis();
    redis.scan.mockResolvedValueOnce(["0", ["nutrition:2024-01-01"]]);
    redis.del.mockRejectedValue(new Error("ECONNRESET"));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    _setBackendForTests(redis as any);
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    await expect(cacheInvalidateMatch(() => true)).resolves.toBeUndefined();

    warnSpy.mockRestore();
  });
});
