import { AsyncLocalStorage } from 'async_hooks';
import type { IncomingMessage } from 'http';
import type { Request } from 'express';

const ALS_KEY = Symbol.for('dyar.clientIp.als');

type Als = AsyncLocalStorage<string | undefined>;

function als(): Als {
  const g = globalThis as typeof globalThis & { [ALS_KEY]?: Als };
  if (!g[ALS_KEY]) {
    g[ALS_KEY] = new AsyncLocalStorage<string | undefined>();
  }
  return g[ALS_KEY];
}

export function parseTrustProxy(raw: string | undefined): boolean | number {
  const value = raw?.trim();
  if (!value) return false;
  const lowered = value.toLowerCase();
  if (lowered === 'false' || lowered === '0' || lowered === 'no' || lowered === 'off') {
    return false;
  }
  if (lowered === 'true' || lowered === 'yes' || lowered === 'on') {
    return 1;
  }
  if (/^\d+$/.test(value)) {
    return Number(value);
  }
  return false;
}

export function normalizeIp(value?: string | null): string | undefined {
  if (!value) return undefined;
  let ip = value.trim();
  if (!ip) return undefined;
  if (ip.startsWith('[') && ip.includes(']')) {
    ip = ip.slice(1, ip.indexOf(']'));
  }
  if (ip.toLowerCase().startsWith('::ffff:')) {
    ip = ip.slice(7);
  }
  if (/[\s/]/.test(ip)) return undefined;
  return ip || undefined;
}

export function runWithClientIp<T>(ip: string | undefined, fn: () => T): T {
  return als().run(normalizeIp(ip), fn);
}

export function currentClientIp(): string | undefined {
  return normalizeIp(als().getStore());
}

function socketStub(ip: string | undefined): { remoteAddress?: string } {
  return { remoteAddress: ip };
}

export function attachRemoteAddress(req: IncomingMessage, ip?: string | undefined): void {
  const address = normalizeIp(ip) ?? currentClientIp();
  const existing = req.socket as { remoteAddress?: string } | undefined;
  if (existing && typeof existing === 'object') {
    if (address && !existing.remoteAddress) {
      Object.defineProperty(existing, 'remoteAddress', {
        value: address,
        configurable: true,
      });
    }
    return;
  }
  const stub = socketStub(address);
  Object.defineProperty(req, 'socket', {
    value: stub,
    configurable: true,
    enumerable: true,
  });
  Object.defineProperty(req, 'connection', {
    value: stub,
    configurable: true,
    enumerable: true,
  });
}

export function prepareAdapterRequest(req: IncomingMessage, ip?: string | undefined): IncomingMessage {
  attachRemoteAddress(req, ip ?? currentClientIp());
  return req;
}

function readExpressIp(req: Request): string | undefined {
  try {
    return normalizeIp(req.ip);
  } catch {
    return undefined;
  }
}

export function clientIp(req: Request): string | undefined {
  return readExpressIp(req) ?? normalizeIp(req.socket?.remoteAddress) ?? currentClientIp();
}

export function loginRateKey(ip: string | undefined, username: string): string {
  return `${ip || 'unknown'}:${username.trim().toLowerCase() || 'blank'}`;
}
