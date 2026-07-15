// ── Server cache (P?): async, Upstash-backed when configured ────────────────
//
// Self-host default (no UPSTASH_REDIS_REST_URL/TOKEN): behaves exactly like
// the old sync in-process Map cache, just wrapped in resolved promises so the
// call sites don't need to branch on backend.
//
// Hosted / serverless: backed by Upstash Redis so cached values survive across
// cold starts and are shared across regions/instances (mirrors the pattern in
// lib/rate-limit.ts). Values are JSON.stringify'd on write; Upstash's default
// automatic-deserialization reverses that on read (it JSON.parses whatever
// string is stored), so no manual JSON.parse is needed on the get() side — do
// not add one, it would double-parse and throw.
//
// Upstash must never be able to break a request: every Redis call is
// try/caught. On error we log once (not once per call — a Redis outage would
// otherwise spam the log on every request) and behave as a cache miss / no-op,
// exactly like "Upstash not configured".

import { Redis } from "@upstash/redis";

interface CacheEntry<T> {
  data: T;
  expiry: number;
}

const store = new Map<string, CacheEntry<unknown>>();

function buildRedisFromEnv(): Redis | null {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? new Redis({ url, token }) : null;
}

// Backend is selected once at module load (mirrors lib/rate-limit.ts).
let redis: Redis | null = buildRedisFromEnv();

// Test-only hook: force a specific backend (a mocked Redis instance, or null
// for the Map fallback) without needing vi.resetModules + env stubbing.
// Not used by app code.
export function _setBackendForTests(client: Redis | null): void {
  redis = client;
}

let warned = false;
function warnOnce(err: unknown): void {
  if (warned) return;
  warned = true;
  console.warn("[cache] Upstash Redis error — falling back to cache-miss/no-op:", err);
}

// cacheInvalidateMatch's predicate is arbitrary JS, which SCAN can't push
// server-side. Every current caller's predicate only ever selects keys under
// the "nutrition:" / "nutrition-range:" namespaces (see lib/notion.ts
// invalidateNutritionForDate and app/api/nutrition/log/[id]/route.ts
// invalidateNutritionCaches), so the Upstash path scopes SCAN to that shared
// prefix and re-applies the predicate client-side to pick the exact keys.
// If a future caller needs a predicate outside this namespace, give this a
// second look — a bare `predicate` scan would need `MATCH *`, which is the
// expensive case this scoping exists to avoid.
const INVALIDATE_MATCH_SCAN_PATTERN = "nutrition*";

// Bounded SCAN → predicate filter → DEL, paginated with count:100 per the
// Upstash docs' guidance, looping until cursor returns to "0". Never throws;
// callers get a no-op on any Redis error.
async function scanAndDelete(
  client: Redis,
  matchPattern: string,
  predicate: (key: string) => boolean
): Promise<void> {
  try {
    let cursor = "0";
    do {
      const [nextCursor, keys] = await client.scan(cursor, {
        match: matchPattern,
        count: 100,
      });
      cursor = nextCursor;
      const toDelete = keys.filter(predicate);
      if (toDelete.length > 0) await client.del(...toDelete);
    } while (cursor !== "0");
  } catch (err) {
    warnOnce(err);
  }
}

export async function cacheGet<T>(key: string): Promise<T | null> {
  if (redis) {
    try {
      const value = await redis.get<T>(key);
      return value ?? null;
    } catch (err) {
      warnOnce(err);
      return null;
    }
  }

  const entry = store.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiry) {
    store.delete(key);
    return null;
  }
  return entry.data as T;
}

export async function cacheSet<T>(
  key: string,
  data: T,
  ttlMs: number = 60_000
): Promise<void> {
  if (redis) {
    try {
      await redis.set(key, JSON.stringify(data), { px: ttlMs });
    } catch (err) {
      warnOnce(err);
    }
    return;
  }

  store.set(key, { data, expiry: Date.now() + ttlMs });
}

export async function cacheInvalidate(prefix: string): Promise<void> {
  if (redis) {
    await scanAndDelete(redis, `${prefix}*`, () => true);
    return;
  }

  for (const key of store.keys()) {
    if (key.startsWith(prefix)) store.delete(key);
  }
}

// Invalidate only the keys a predicate selects. Lets callers scope eviction
// precisely (e.g. a single date + any cached ranges that overlap it) instead of
// blowing a whole prefix.
export async function cacheInvalidateMatch(
  predicate: (key: string) => boolean
): Promise<void> {
  if (redis) {
    await scanAndDelete(redis, INVALIDATE_MATCH_SCAN_PATTERN, predicate);
    return;
  }

  for (const key of store.keys()) {
    if (predicate(key)) store.delete(key);
  }
}
