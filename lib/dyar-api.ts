import { isAbortError } from './erp-state';
import {
  invalidateMutationFamily,
  invalidateQueryCache,
  queryCacheIdentity,
  setQueryCacheIdentity,
  shouldCacheGet,
  ttlMsFor,
  withQueryCache,
} from './query-cache';
import {
  classifyHttpFailure,
  isAuthRecoveryPath,
  isCircuitOpen,
  recordRequestFailure,
  recordRequestSuccess,
  resetNetworkSafety,
  retryAfterMs,
  shouldSuppressAuthLoop,
} from './net/safety';
import { beginLocalMutation, markLocalMutation } from './sync/coordinator';
import { NETWORK_LIMITS } from './sync/policy';
import { DyarErpState } from './dyar-types';
import { resolveApiOrigin } from './api-origin';

let memorySessionToken = '';
const getFlights = new Map<string, Promise<unknown>>();
let activeGets = 0;
const getWaiters: Array<() => void> = [];

export function setMemorySessionToken(token: string | null): void {
  memorySessionToken = token || '';
  if (!token) setQueryCacheIdentity(null);
  invalidateQueryCache();
}

export function setApiCacheIdentity(identity: string | null): void {
  setQueryCacheIdentity(identity);
}

export class DyarApiError extends Error {
  status: number;
  code: string;
  details: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

type CoreValuesRequiredListener = (details: Record<string, unknown>) => void;
let coreValuesRequiredListener: CoreValuesRequiredListener | null = null;

export function setCoreValuesRequiredListener(listener: CoreValuesRequiredListener | null): void {
  coreValuesRequiredListener = listener;
}

export function isAccessDenied(error: unknown): boolean {
  return error instanceof DyarApiError && (error.status === 401 || error.status === 403);
}

export type DyarRequestInit = RequestInit & { skipCache?: boolean; trigger?: string };

function flightKey(path: string): string {
  return `${queryCacheIdentity()}::GET::${path}`;
}

async function acquireGetSlot(): Promise<void> {
  if (activeGets < NETWORK_LIMITS.maxConcurrentGets) {
    activeGets += 1;
    return;
  }
  await new Promise<void>((resolve) => getWaiters.push(resolve));
  activeGets += 1;
}

function releaseGetSlot(): void {
  activeGets = Math.max(0, activeGets - 1);
  const next = getWaiters.shift();
  if (next) next();
}

function logNet(entry: Record<string, unknown>): void {
  if (process.env.NODE_ENV === 'production') return;
  console.debug('[dyar-net]', entry);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function sendDyarRequest<T>(path: string, init: RequestInit = {}, attempt = 0): Promise<T> {
  const method = (init.method || 'GET').toUpperCase();
  if (method === 'GET' && isCircuitOpen(path) && !isAuthRecoveryPath(path, method)) {
    throw new DyarApiError(403, 'CIRCUIT_OPEN', 'Automatic retries paused for this resource. Use Retry.');
  }
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (memorySessionToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${memorySessionToken}`);
  }
  const started = Date.now();
  let response: Response;
  try {
    response = await fetch(`${resolveApiOrigin()}${path}`, {
      ...init,
      headers,
      credentials: 'include',
    });
  } catch (error) {
    if (isAbortError(error)) throw error;
    const kind = 'network' as const;
    if (method === 'GET' && attempt < NETWORK_LIMITS.maxGetRetries) {
      const wait = 400 * 2 ** attempt + Math.floor(Math.random() * 200);
      await sleep(wait);
      return sendDyarRequest<T>(path, init, attempt + 1);
    }
    recordRequestFailure(path, kind);
    throw new DyarApiError(0, 'NETWORK', 'Cannot reach the DYAR API');
  }

  const contentType = response.headers.get('content-type');
  const text = await response.text();
  let body: ({ error?: string; code?: string } & T) | Record<string, unknown> = {};
  try {
    body = text ? (JSON.parse(text) as { error?: string; code?: string } & T) : {};
  } catch {
    body = {};
  }

  if (!response.ok) {
    const kind = classifyHttpFailure(response.status, contentType, text);
    logNet({
      path: path.split('?')[0],
      status: response.status,
      kind,
      attempt,
      ms: Date.now() - started,
    });
    if (kind === 'auth' && !isAuthRecoveryPath(path, method) && shouldSuppressAuthLoop()) {
      recordRequestFailure(path, kind);
      throw new DyarApiError(401, 'AUTH_EXPIRED', 'Session expired');
    }
    if (method === 'GET' && (kind === 'server' || kind === 'rateLimit') && attempt < NETWORK_LIMITS.maxGetRetries) {
      const wait = kind === 'rateLimit' ? retryAfterMs(response) || 5_000 : 400 * 2 ** attempt + Math.floor(Math.random() * 200);
      await sleep(wait);
      return sendDyarRequest<T>(path, init, attempt + 1);
    }
    const parsed = body as { error?: string; code?: string } & Record<string, unknown>;
    if (parsed.code === 'CORE_VALUES_REQUIRED') {
      const details = { ...parsed, kind };
      coreValuesRequiredListener?.(details);
      throw new DyarApiError(response.status, 'CORE_VALUES_REQUIRED', parsed.error || 'Daily core values acknowledgement is required', details);
    }
    recordRequestFailure(path, kind, retryAfterMs(response));
    throw new DyarApiError(
      response.status,
      kind === 'hostBlock' ? 'HOST_BLOCK' : parsed.code || 'API_ERROR',
      kind === 'hostBlock'
        ? 'Hosting denied this request. Automatic retries stopped.'
        : parsed.error || `API request failed (${response.status})`,
      { kind }
    );
  }

  recordRequestSuccess(path);
  return body as T;
}

export async function dyarRequest<T>(path: string, init: DyarRequestInit = {}): Promise<T> {
  const { skipCache, trigger, ...rest } = init;
  const method = (rest.method || 'GET').toUpperCase();
  let mutationId: string | undefined;
  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
    mutationId = beginLocalMutation();
    const headers = new Headers(rest.headers);
    headers.set('X-Dyar-Mutation-Id', mutationId);
    rest.headers = headers;
  }
  if (method === 'GET') {
    const key = flightKey(path);
    const pending = getFlights.get(key);
    if (pending) {
      logNet({ path: path.split('?')[0], deduped: true, trigger: trigger || 'get' });
      return pending as Promise<T>;
    }
    const run = (async () => {
      await acquireGetSlot();
      try {
        if (shouldCacheGet(path)) {
          return await withQueryCache(path, () => sendDyarRequest<T>(path, skipCache ? { ...rest, cache: 'no-store' } : rest), {
            ttlMs: ttlMsFor(path),
            skipTtl: Boolean(skipCache),
          });
        }
        return await sendDyarRequest<T>(path, skipCache ? { ...rest, cache: 'no-store' } : rest);
      } finally {
        releaseGetSlot();
      }
    })();
    getFlights.set(key, run);
    void run.then(
      () => {
        if (getFlights.get(key) === run) getFlights.delete(key);
      },
      () => {
        if (getFlights.get(key) === run) getFlights.delete(key);
      }
    );
    return run;
  }
  const result = await sendDyarRequest<T>(path, rest);
  invalidateMutationFamily(path);
  if (path.startsWith('/api/crm')) {
    invalidateQueryCache('/api/crm/overview');
    invalidateQueryCache('/api/crm/analytics');
    if (path.includes('/customers')) {
      invalidateQueryCache('/api/crm/units');
      invalidateQueryCache('/api/crm/leads');
      invalidateQueryCache('/api/crm/follow-ups');
    }
    if (path.includes('/leads') || path.includes('/follow-ups') || path.includes('/units') || path.includes('/interactions')) {
      invalidateQueryCache('/api/crm/customers');
      invalidateQueryCache('/api/crm/follow-ups');
      invalidateQueryCache('/api/crm/leads');
    }
  }
  if (path.startsWith('/api/projects')) {
    invalidateQueryCache('/api/crm/leads');
    invalidateQueryCache('/api/crm/overview');
  }
  if (path.startsWith('/api/tech/')) {
    invalidateQueryCache('/api/tech/overview');
    if (!path.startsWith('/api/tech/workspaces')) invalidateQueryCache('/api/tech/workspaces');
  }
  markLocalMutation(path, mutationId);
  return result;
}

export async function dyarFetch(path: string, init: DyarRequestInit = {}): Promise<DyarErpState> {
  return dyarRequest<DyarErpState>(path, init);
}

export async function fetchAuthorizedBlob(path: string): Promise<Blob> {
  const headers = new Headers();
  if (memorySessionToken) headers.set('Authorization', `Bearer ${memorySessionToken}`);
  const response = await fetch(`${resolveApiOrigin()}${path}`, { headers, credentials: 'include' });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new DyarApiError(response.status, 'API_ERROR', body.error || `Export failed (${response.status})`);
  }
  return response.blob();
}

export async function downloadCsv(path: string, filename: string): Promise<void> {
  const blob = await fetchAuthorizedBlob(path);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export { resolveApiOrigin };
