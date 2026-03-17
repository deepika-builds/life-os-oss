interface CacheEntry<T> { data: T; expiry: number; }
const store = new Map<string, CacheEntry<unknown>>();

export function cacheGet<T>(key: string): T | null {
  const entry = store.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiry) { store.delete(key); return null; }
  return entry.data as T;
}
export function cacheSet<T>(key: string, data: T, ttlMs: number = 60_000): void {
  store.set(key, { data, expiry: Date.now() + ttlMs });
}
export function cacheInvalidate(prefix: string): void {
  for (const key of store.keys()) { if (key.startsWith(prefix)) store.delete(key); }
}
