import type { Express } from 'express';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import type { NextRequest } from 'next/server';

let app: Express | null = null;
let boot: Promise<Express> | null = null;

async function getApp(): Promise<Express> {
  if (app) {
    return app;
  }
  if (!boot) {
    boot = (async () => {
      const { switchDatabase } = await import('../server/src/db.js');
      const { runMigrations } = await import('../server/src/migrate.js');
      const { seedAccountsIfEmpty } = await import('../server/src/services/accounts.js');
      const { mapLegacyAccounts } = await import('../server/src/auth/bootstrap.js');
      const { createApp } = await import('../server/src/app.js');
      await switchDatabase('migration');
      await runMigrations();
      await seedAccountsIfEmpty();
      await mapLegacyAccounts();
      await switchDatabase('runtime');
      app = createApp();
      console.log('DYAR API attached to Next.js (no extra port)');
      return app;
    })();
  }
  return boot;
}

export async function dispatchDyarApi(request: NextRequest): Promise<Response> {
  const expressApp = await getApp();
  const url = new URL(request.url);
  const body = Buffer.from(await request.arrayBuffer());

  return new Promise((resolve, reject) => {
    const req = Readable.from(body.length ? [body] : []) as IncomingMessage;
    req.method = request.method;
    req.url = `${url.pathname}${url.search}`;
    req.headers = Object.fromEntries(request.headers.entries());

    const chunks: Buffer[] = [];
    let statusCode = 200;
    const headers = new Headers();

    const res = {
      statusCode: 200,
      headersSent: false,
      setHeader(name: string, value: string | number | readonly string[]) {
        const key = String(name);
        const rendered = Array.isArray(value) ? value.join(', ') : String(value);
        if (key.toLowerCase() === 'set-cookie') {
          headers.append('Set-Cookie', rendered);
        } else {
          headers.set(key, rendered);
        }
        return res;
      },
      append(name: string, value: string | number | readonly string[]) {
        const rendered = Array.isArray(value) ? value.join(', ') : String(value);
        headers.append(name, rendered);
        return res;
      },
      getHeader(name: string) {
        return headers.get(name) ?? undefined;
      },
      removeHeader(name: string) {
        headers.delete(name);
      },
      writeHead(code: number, reason?: unknown, maybeHeaders?: unknown) {
        statusCode = code;
        res.statusCode = code;
        res.headersSent = true;
        const extra = (typeof reason === 'object' && reason ? reason : maybeHeaders) as
          | Record<string, string | number | string[]>
          | undefined;
        if (extra) {
          for (const [key, value] of Object.entries(extra)) {
            headers.set(key, Array.isArray(value) ? value.join(', ') : String(value));
          }
        }
        return res;
      },
      write(chunk: unknown) {
        if (chunk) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as ArrayBufferLike));
        }
        return true;
      },
      end(chunk?: unknown) {
        if (chunk) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as ArrayBufferLike));
        }
        res.headersSent = true;
        const status = res.statusCode || statusCode;
        const payload =
          status === 204 || status === 304 || chunks.length === 0
            ? null
            : Buffer.concat(chunks);
        resolve(new Response(payload, { status, headers }));
      },
      on() {
        return res;
      },
      once() {
        return res;
      },
      emit() {
        return false;
      },
      cork() {},
      uncork() {},
    };

    try {
      expressApp(req, res as unknown as ServerResponse);
    } catch (error) {
      reject(error);
    }
  });
}
