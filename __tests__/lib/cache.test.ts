import { describe, it, expect, beforeEach, vi } from "vitest";
import { cacheGet, cacheSet, cacheInvalidate } from "@/lib/cache";

// The cache module uses a module-level Map singleton. We use a unique
// "test:" prefix for all keys so tests don't collide with each other or
// with any real runtime data.

beforeEach(() => {
  cacheInvalidate("test:");
});

describe("cacheGet / cacheSet", () => {
  it("stores and retrieves a value before TTL", () => {
    cacheSet("test:greeting", "hello");
    expect(cacheGet("test:greeting")).toBe("hello");
  });

  it("returns null for a key that was never set", () => {
    expect(cacheGet("test:no-such-key")).toBeNull();
  });

  it("overwrites an existing entry", () => {
    cacheSet("test:overwrite", "first");
    cacheSet("test:overwrite", "second");
    expect(cacheGet("test:overwrite")).toBe("second");
  });

  it("stores objects and arrays", () => {
    cacheSet("test:obj", { a: 1, b: [2, 3] });
    expect(cacheGet("test:obj")).toEqual({ a: 1, b: [2, 3] });
  });

  it("returns null after the TTL has elapsed", () => {
    vi.useFakeTimers();
    cacheSet("test:expires", "data", 1_000); // 1 second TTL
    vi.advanceTimersByTime(1_001);
    expect(cacheGet("test:expires")).toBeNull();
  });

  it("still returns the value just before TTL expires", () => {
    vi.useFakeTimers();
    cacheSet("test:nearly-expired", "data", 5_000);
    vi.advanceTimersByTime(4_999);
    expect(cacheGet("test:nearly-expired")).toBe("data");
  });

  it("uses a default TTL of 60 seconds", () => {
    vi.useFakeTimers();
    cacheSet("test:default-ttl", "data"); // no explicit TTL
    vi.advanceTimersByTime(59_999);
    expect(cacheGet("test:default-ttl")).toBe("data");
    vi.advanceTimersByTime(2); // total: 60_001 ms
    expect(cacheGet("test:default-ttl")).toBeNull();
  });

  it("deletes the expired entry from the store (no phantom memory)", () => {
    vi.useFakeTimers();
    cacheSet("test:clean", "data", 500);
    vi.advanceTimersByTime(600);
    // First get triggers delete; second get should also return null
    cacheGet("test:clean");
    expect(cacheGet("test:clean")).toBeNull();
  });
});

describe("cacheInvalidate", () => {
  it("removes all keys that start with the given prefix", () => {
    cacheSet("test:food:apple", "apple");
    cacheSet("test:food:banana", "banana");
    cacheSet("test:other", "keep");
    cacheInvalidate("test:food:");
    expect(cacheGet("test:food:apple")).toBeNull();
    expect(cacheGet("test:food:banana")).toBeNull();
    expect(cacheGet("test:other")).toBe("keep");
  });

  it("is a no-op when no keys match the prefix", () => {
    cacheSet("test:persist", "value");
    cacheInvalidate("test:no-match:");
    expect(cacheGet("test:persist")).toBe("value");
  });

  it("removes multiple keys that share a broader prefix", () => {
    cacheSet("test:a", 1);
    cacheSet("test:b", 2);
    cacheInvalidate("test:");
    expect(cacheGet("test:a")).toBeNull();
    expect(cacheGet("test:b")).toBeNull();
  });

  it("only removes keys with matching prefix, not partial matches", () => {
    cacheSet("test:nutrition:2024-01-01", "meals");
    cacheSet("test:nutrition-profile", "profile");
    cacheInvalidate("test:nutrition:");
    expect(cacheGet("test:nutrition:2024-01-01")).toBeNull();
    expect(cacheGet("test:nutrition-profile")).toBe("profile"); // hyphen not colon
  });
});
