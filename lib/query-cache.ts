const DEFAULT_TTL_MS = 30_000;
const LOOKUP_TTL_MS = 5 * 60_000;

type CacheEntry = { value: unknown; at: number };

const store = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<unknown>>();

const LOOKUP_PATHS = new Set([
  '/api/crm/lookups',
  '/api/crm/users/assignees',
  '/api/admin/permissions',
  '/api/admin/roles',
  '/api/admin/departments',
]);

export function ttlMsFor(path: string): number {
  const base = path.split('?')[0];
  return LOOKUP_PATHS.has(base) ? LOOKUP_TTL_MS : DEFAULT_TTL_MS;
}

export function shouldCacheGet(path: string): boolean {
  const base = path.split('?')[0];
  if (base === '/api/state' || base.startsWith('/api/state/')) return false;
  if (base.startsWith('/api/auth/')) return false;
  if (base.startsWith('/api/backup')) return false;
  return base.startsWith('/api/');
}

export function cacheFamily(path: string): string {
  const segs = path.split('?')[0].split('/').filter(Boolean);
  if (segs[0] === 'api' && segs[1]) return `/api/${segs[1]}`;
  return path.split('?')[0];
}

export function peekQueryCache<T>(key: string): { value: T; at: number } | undefined {
  const entry = store.get(key);
  if (!entry) return undefined;
  return { value: entry.value as T, at: entry.at };
}

export function setQueryCache(key: string, value: unknown, at = Date.now()): void {
  store.set(key, { value, at });
}

export function invalidateQueryCache(match?: string): number {
  if (!match) {
    const size = store.size;
    store.clear();
    return size;
  }
  let removed = 0;
  for (const key of [...store.keys()]) {
    if (key === match || key.startsWith(match)) {
      store.delete(key);
      removed += 1;
    }
  }
  return removed;
}

export function invalidateMutationFamily(path: string): void {
  invalidateQueryCache(cacheFamily(path));
}

export async function withQueryCache<T>(
  key: string,
  loader: () => Promise<T>,
  options: { ttlMs?: number } = {}
): Promise<T> {
  const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
  const now = Date.now();
  const hit = store.get(key);
  if (hit && now - hit.at < ttlMs) {
    return hit.value as T;
  }
  const pending = inflight.get(key);
  if (pending) {
    return pending as Promise<T>;
  }
  const request = (async () => {
    const value = await loader();
    store.set(key, { value, at: Date.now() });
    return value;
  })();
  inflight.set(key, request);
  try {
    return (await request) as T;
  } finally {
    inflight.delete(key);
  }
}

export function resetQueryCacheForTests(): void {
  store.clear();
  inflight.clear();
}
