interface CacheEntry {
  value: unknown;
  expiresAt: number;
}

const MAX_ENTRIES = 500;
const store = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<unknown>>();

function pruneExpired(now: number): void {
  for (const [key, entry] of store) {
    if (entry.expiresAt <= now) {
      store.delete(key);
    }
  }
  while (store.size >= MAX_ENTRIES) {
    const oldestKey = store.keys().next().value;
    if (oldestKey === undefined) break;
    store.delete(oldestKey);
  }
}

/**
 * Bounded TTL cache with in-flight request deduplication.
 * Keeps live-feed quota usage low and prevents cache-miss stampedes.
 * Failed loads are never cached.
 */
export async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = store.get(key);
  if (hit && hit.expiresAt > now) {
    // Refresh insertion order for simple LRU eviction.
    store.delete(key);
    store.set(key, hit);
    return hit.value as T;
  }

  const pending = inflight.get(key);
  if (pending) {
    return pending as Promise<T>;
  }

  const promise = load()
    .then((value) => {
      const writeTime = Date.now();
      pruneExpired(writeTime);
      store.set(key, { value, expiresAt: writeTime + ttlMs });
      return value;
    })
    .finally(() => {
      inflight.delete(key);
    });

  inflight.set(key, promise);
  return promise;
}

export function clearCache(): void {
  store.clear();
  inflight.clear();
}

export function cacheSize(): number {
  return store.size;
}
