const DEFAULT_TTL_MS = 30_000;
const LOOKUP_TTL_MS = 5 * 60_000;

type CacheEntry = { value: unknown; at: number; identity: string; generation: number; epoch: number };

const store = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<unknown>>();
const familyEpoch = new Map<string, number>();

let cacheIdentity = 'anonymous';
let cacheGeneration = 0;

export type QueryCacheEvent =
  | { type: 'invalidate'; family: string; generation: number }
  | { type: 'identity'; generation: number }
  | { type: 'clear'; generation: number };

type QueryCacheListener = (event: QueryCacheEvent) => void;
const listeners = new Set<QueryCacheListener>();

export function queryCacheGeneration(): number {
  return cacheGeneration;
}

export function subscribeQueryCache(listener: QueryCacheListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function emitCacheEvent(event: QueryCacheEvent): void {
  listeners.forEach((listener) => listener(event));
}

const LOOKUP_PATHS = new Set([
  '/api/crm/lookups',
  '/api/crm/users/assignees',
  '/api/admin/permissions',
  '/api/admin/roles',
  '/api/admin/departments',
  '/api/tech/engineers',
  '/api/tech/uom',
]);

export function setQueryCacheIdentity(identity: string | null): void {
  const next = identity && identity.trim() ? identity.trim() : 'anonymous';
  if (next === cacheIdentity) return;
  cacheIdentity = next;
  cacheGeneration += 1;
  store.clear();
  inflight.clear();
  familyEpoch.clear();
  emitCacheEvent({ type: 'identity', generation: cacheGeneration });
}

export function queryCacheIdentity(): string {
  return cacheIdentity;
}

export function ttlMsFor(path: string): number {
  const base = path.split('?')[0];
  if (LOOKUP_PATHS.has(base)) return LOOKUP_TTL_MS;
  if (base === '/api/crm/analytics') return 120_000;
  if (base === '/api/crm/overview') return 60_000;
  return DEFAULT_TTL_MS;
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
  if (segs[0] === 'api' && segs[1] === 'crm' && segs[2]) return `/api/crm/${segs[2]}`;
  if (segs[0] === 'api' && segs[1] === 'tech' && segs[2]) return `/api/tech/${segs[2]}`;
  if (segs[0] === 'api' && segs[1]) return `/api/${segs[1]}`;
  return path.split('?')[0];
}

function scopedKey(key: string): string {
  return `${cacheIdentity}::${key}`;
}

function rawKey(scoped: string): string {
  return scoped.includes('::') ? scoped.slice(scoped.indexOf('::') + 2) : scoped;
}

function epochFor(path: string): number {
  return familyEpoch.get(cacheFamily(path)) ?? 0;
}

function bumpFamilyEpoch(path: string): void {
  const family = cacheFamily(path);
  familyEpoch.set(family, epochFor(path) + 1);
}

function entryIsLive(entry: CacheEntry | undefined, key: string): entry is CacheEntry {
  return Boolean(
    entry &&
      entry.identity === cacheIdentity &&
      entry.generation === cacheGeneration &&
      entry.epoch === epochFor(key)
  );
}

export function peekQueryCache<T>(key: string): { value: T; at: number } | undefined {
  const entry = store.get(scopedKey(key));
  if (!entryIsLive(entry, key)) return undefined;
  return { value: entry.value as T, at: entry.at };
}

export function setQueryCache(key: string, value: unknown, at = Date.now()): void {
  store.set(scopedKey(key), {
    value,
    at,
    identity: cacheIdentity,
    generation: cacheGeneration,
    epoch: epochFor(key),
  });
}

export function invalidateQueryCache(match?: string): number {
  if (!match) {
    const size = store.size;
    store.clear();
    inflight.clear();
    familyEpoch.clear();
    cacheGeneration += 1;
    emitCacheEvent({ type: 'clear', generation: cacheGeneration });
    return size;
  }
  bumpFamilyEpoch(match);
  let removed = 0;
  for (const key of [...store.keys()]) {
    const raw = rawKey(key);
    if (raw === match || raw.startsWith(match) || key.startsWith(match)) {
      store.delete(key);
      removed += 1;
    }
  }
  for (const key of [...inflight.keys()]) {
    const raw = rawKey(key);
    if (raw === match || raw.startsWith(match) || key.startsWith(match)) {
      inflight.delete(key);
    }
  }
  emitCacheEvent({ type: 'invalidate', family: cacheFamily(match), generation: cacheGeneration });
  return removed;
}

export function invalidateMutationFamily(path: string): string {
  const family = cacheFamily(path);
  invalidateQueryCache(family);
  return family;
}

function startLoad<T>(fullKey: string, loader: () => Promise<T>, identity: string, generation: number, epoch: number): Promise<T> {
  const pending = inflight.get(fullKey);
  if (pending) return pending as Promise<T>;
  const request = (async () => {
    const value = await loader();
    const key = rawKey(fullKey);
    if (identity === cacheIdentity && generation === cacheGeneration && epoch === epochFor(key)) {
      store.set(fullKey, { value, at: Date.now(), identity, generation, epoch });
    }
    return value;
  })();
  inflight.set(fullKey, request);
  void request.then(
    () => {
      if (inflight.get(fullKey) === request) inflight.delete(fullKey);
    },
    () => {
      if (inflight.get(fullKey) === request) inflight.delete(fullKey);
    }
  );
  return request as Promise<T>;
}

export async function withQueryCache<T>(
  key: string,
  loader: () => Promise<T>,
  options: { ttlMs?: number; skipTtl?: boolean } = {}
): Promise<T> {
  const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
  const now = Date.now();
  const identity = cacheIdentity;
  const generation = cacheGeneration;
  const epoch = epochFor(key);
  const fullKey = scopedKey(key);
  const hit = store.get(fullKey);
  if (!options.skipTtl && entryIsLive(hit, key) && now - hit.at < ttlMs) {
    return hit.value as T;
  }
  return startLoad(fullKey, loader, identity, generation, epoch);
}

export function resetQueryCacheForTests(): void {
  store.clear();
  inflight.clear();
  familyEpoch.clear();
  listeners.clear();
  cacheIdentity = 'anonymous';
  cacheGeneration = 0;
}
