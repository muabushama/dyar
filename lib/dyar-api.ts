import { DyarErpState } from './dyar-types';

const API_URL =
  process.env.NEXT_PUBLIC_API_URL ||
  (process.env.NODE_ENV === 'production' ? '' : '');
const API_SECRET = process.env.NEXT_PUBLIC_API_SECRET || '';

let memorySessionToken = '';

export function setMemorySessionToken(token: string | null): void {
  memorySessionToken = token || '';
}

export class DyarApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function dyarRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (API_SECRET && !path.startsWith('/api/auth') && !path.startsWith('/api/admin')) {
    headers.set('x-api-key', API_SECRET);
  }
  if (memorySessionToken) {
    headers.set('Authorization', `Bearer ${memorySessionToken}`);
  }

  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...init,
      headers,
      credentials: 'include',
    });
  } catch {
    throw new DyarApiError(0, 'NETWORK', 'Cannot reach the DYAR API');
  }

  const body = (await response.json().catch(() => ({}))) as {
    error?: string;
    code?: string;
  } & T;

  if (!response.ok) {
    throw new DyarApiError(
      response.status,
      body.code || 'API_ERROR',
      body.error || `API request failed (${response.status})`
    );
  }

  return body as T;
}

export async function dyarFetch(path: string, init: RequestInit = {}): Promise<DyarErpState> {
  return dyarRequest<DyarErpState>(path, init);
}

export { API_URL };
