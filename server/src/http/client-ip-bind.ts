import http from 'http';
import https from 'https';
import type { IncomingMessage } from 'http';
import { normalizeIp, runWithClientIp } from './client-ip.js';

const BOUND_KEY = Symbol.for('dyar.clientIp.httpBound');

function patchServerEmit(prototype: { emit: (...args: [string, ...unknown[]]) => boolean }): void {
  const original = prototype.emit;
  prototype.emit = function patchedEmit(event: string, ...args: unknown[]): boolean {
    if (event === 'request') {
      const req = args[0] as IncomingMessage | undefined;
      const ip = normalizeIp(req?.socket?.remoteAddress);
      return runWithClientIp(ip, () => original.call(this, event, ...args));
    }
    return original.call(this, event, ...args);
  };
}

export function bindClientIpFromNodeHttp(): void {
  const g = globalThis as typeof globalThis & { [BOUND_KEY]?: boolean };
  if (g[BOUND_KEY]) return;
  g[BOUND_KEY] = true;
  patchServerEmit(http.Server.prototype);
  patchServerEmit(https.Server.prototype);
}
