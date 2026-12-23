import { isAbortError } from './erp-state';
import {
  invalidateMutationFamily,
  invalidateQueryCache,
  shouldCacheGet,
  ttlMsFor,
  withQueryCache,
} from './query-cache';
import { DyarErpState } from './dyar-types';

const API_URL =
  process.env.NEXT_PUBLIC_API_URL ||
  (process.env.NODE_ENV === 'production' ? '' : '');

let memorySessionToken = '';

export function setMemorySessionToken(token: string | null): void {
  memorySessionToken = token || '';
  invalidateQueryCache();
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
  if (method === 'GET' && !skipCache && shouldCacheGet(path)) {
    return withQueryCache(path, () => sendDyarRequest<T>(path, rest), { ttlMs: ttlMsFor(path) });
  }
  const result = await sendDyarRequest<T>(path, rest);
  if (method !== 'GET') {
    invalidateMutationFamily(path);
  }
  return result;
}

export async function dyarFetch(path: string, init: DyarRequestInit = {}): Promise<DyarErpState> {
  return dyarRequest<DyarErpState>(path, init);
}

export { API_URL };
