import { cacheFamily } from '@/lib/query-cache';

export type RequestClass = 'ok' | 'auth' | 'forbidden' | 'rateLimit' | 'server' | 'network' | 'hostBlock';

type Circuit = { openUntil: number; failures: number; lastStatus: number };

const circuits = new Map<string, Circuit>();
const recentAuthExpiry = { at: 0 };

export function classifyHttpFailure(status: number, contentType: string | null, bodyText: string): RequestClass {
  if (status === 401) return 'auth';
  if (status === 429) return 'rateLimit';
  if (status >= 500) return 'server';
  if (status === 403) {
    const html = (contentType || '').includes('text/html') || /^\s*</.test(bodyText);
    const hostinger = /access to this resource on the server is denied/i.test(bodyText);
    if (html || hostinger) return 'hostBlock';
    return 'forbidden';
  }
  if (status === 0) return 'network';
  return 'server';
}

export function circuitKey(path: string): string {
  return cacheFamily(path);
}

function authPath(path: string): string {
  return path.split('?')[0];
}

/** Anonymous session probe and credential POSTs must not trip the expiry circuit. */
export function isAuthRecoveryPath(path: string, method = 'GET'): boolean {
  const base = authPath(path);
  const verb = method.toUpperCase();
  if (verb === 'GET' && base === '/api/auth/me') return true;
  if (base === '/api/auth/login' || base === '/api/auth/forgot-password') return true;
  return false;
}

export function isCircuitOpen(path: string, now = Date.now()): boolean {
  const item = circuits.get(circuitKey(path));
  return Boolean(item && item.openUntil > now);
}

export function recordRequestSuccess(path: string): void {
  circuits.delete(circuitKey(path));
}

export function recordRequestFailure(path: string, kind: RequestClass, retryAfterMs?: number): number {
  const key = circuitKey(path);
  const now = Date.now();
  const current = circuits.get(key) || { openUntil: 0, failures: 0, lastStatus: 0 };
  current.failures += 1;
  let hold = 1_000 * 2 ** Math.min(current.failures, 5);
  hold = Math.min(hold, 60_000) + Math.floor(Math.random() * 250);
  if (kind === 'rateLimit') hold = Math.max(hold, retryAfterMs || 5_000);
  if (kind === 'forbidden' || kind === 'hostBlock') hold = 60_000 * 15;
  if (kind === 'auth') {
    if (isAuthRecoveryPath(path)) {
      return 0;
    }
    recentAuthExpiry.at = now;
    hold = 60_000;
  }
  current.openUntil = now + hold;
  circuits.set(key, current);
  return hold;
}

export function retryAfterHeaderMs(raw: string | null | undefined, now = Date.now()): number | undefined {
  if (!raw) return undefined;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(raw);
  if (Number.isFinite(date)) return Math.max(0, date - now);
  return undefined;
}

export function retryAfterMs(response: Response): number | undefined {
  return retryAfterHeaderMs(response.headers.get('retry-after'));
}

export function shouldSuppressAuthLoop(now = Date.now()): boolean {
  return now - recentAuthExpiry.at < 15_000;
}

export function resetNetworkSafety(): void {
  circuits.clear();
  recentAuthExpiry.at = 0;
}

export function resetNetworkSafetyForTests(): void {
  resetNetworkSafety();
}

export function circuitSnapshotForTests(): Array<{ key: string; failures: number }> {
  return [...circuits.entries()].map(([key, value]) => ({ key, failures: value.failures }));
}
