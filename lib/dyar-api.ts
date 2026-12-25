import { isAbortError } from './erp-state';
import {
  invalidateMutationFamily,
  invalidateQueryCache,
  setQueryCacheIdentity,
  shouldCacheGet,
  ttlMsFor,
  withQueryCache,
} from './query-cache';
import { beginLocalMutation, markLocalMutation } from './sync/coordinator';
import { DyarErpState } from './dyar-types';

const API_URL =
  process.env.NEXT_PUBLIC_API_URL ||
  (process.env.NODE_ENV === 'production' ? '' : '');

let memorySessionToken = '';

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

export function isAccessDenied(error: unknown): boolean {
  return error instanceof DyarApiError && (error.status === 401 || error.status === 403);
}

export type DyarRequestInit = RequestInit & { skipCache?: boolean };

async function sendDyarRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (memorySessionToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${memorySessionToken}`);
  }
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...init,
      headers,
      credentials: 'include',
    });
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new DyarApiError(0, 'NETWORK', 'Cannot reach the DYAR API');
  }

  const body = (await response.json().catch(() => ({}))) as {
    error?: string;
    code?: string;
  } & T;

  if (!response.ok) {
    const { error: _error, code: _code, ...details } = body as Record<string, unknown>;
    throw new DyarApiError(
      response.status,
      body.code || 'API_ERROR',
      body.error || `API request failed (${response.status})`,
      details
    );
  }

  return body as T;
}

export async function dyarRequest<T>(path: string, init: DyarRequestInit = {}): Promise<T> {
  const { skipCache, ...rest } = init;
  const method = (rest.method || 'GET').toUpperCase();
  let mutationId: string | undefined;
  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
    mutationId = beginLocalMutation();
    const headers = new Headers(rest.headers);
    headers.set('X-Dyar-Mutation-Id', mutationId);
    rest.headers = headers;
  }
  if (method === 'GET' && !skipCache && shouldCacheGet(path)) {
    return withQueryCache(path, () => sendDyarRequest<T>(path, rest), { ttlMs: ttlMsFor(path) });
  }
  const result = await sendDyarRequest<T>(path, skipCache ? { ...rest, cache: 'no-store' } : rest);
  if (method !== 'GET') {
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
      }
    }
    if (path.startsWith('/api/projects')) {
      invalidateQueryCache('/api/crm/leads');
      invalidateQueryCache('/api/crm/overview');
    }
    markLocalMutation(path, mutationId);
  }
  return result;
}

export async function dyarFetch(path: string, init: DyarRequestInit = {}): Promise<DyarErpState> {
  return dyarRequest<DyarErpState>(path, init);
}

export async function downloadCsv(path: string, filename: string): Promise<void> {
  const headers = new Headers();
  if (memorySessionToken) headers.set('Authorization', `Bearer ${memorySessionToken}`);
  const response = await fetch(`${API_URL}${path}`, { headers, credentials: 'include' });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new DyarApiError(response.status, 'API_ERROR', body.error || `Export failed (${response.status})`);
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export { API_URL };
