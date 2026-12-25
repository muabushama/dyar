import { NextRequest } from 'next/server';
import { ensureDyarBackend } from '@/lib/dyar-backend';
import { loadAuthUser, parseCookies, SESSION_COOKIE } from '../../../../server/src/auth/session';
import { HttpError } from '../../../../server/src/errors';
import { remoteSyncMode } from '../../../../server/src/sync/policy';
import { SSE_HEADERS, startSseSession } from '../../../../server/src/sync/sse';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function jsonError(status: number, code: string, error: string): Response {
  return new Response(JSON.stringify({ error, code }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export async function GET(request: NextRequest) {
  if (remoteSyncMode() !== 'sse') {
    return new Response(null, { status: 204 });
  }

  const token =
    request.headers.get('authorization')?.replace(/^bearer\s+/i, '').trim() ||
    request.cookies.get(SESSION_COOKIE)?.value ||
    parseCookies(request.headers.get('cookie') || '')[SESSION_COOKIE] ||
    null;
  if (!token) {
    return jsonError(401, 'UNAUTHORIZED', 'Authentication required');
  }

  try {
    await ensureDyarBackend();
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Runtime unavailable';
    return jsonError(503, 'RUNTIME_NOT_READY', message);
  }

  let user;
  try {
    user = await loadAuthUser(token);
  } catch (error) {
    if (error instanceof HttpError) {
      return jsonError(error.status, error.code, error.message);
    }
    const message = error instanceof Error ? error.message : 'Runtime unavailable';
    return jsonError(503, 'RUNTIME_NOT_READY', message);
  }

  const encoder = new TextEncoder();
  let cleanup: (() => void) | undefined;

  const stream = new ReadableStream({
    start(controller) {
      const send = (chunk: string) => {
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          cleanup?.();
        }
      };
      cleanup = startSseSession(user, token, send, () => {
        try {
          controller.close();
        } catch {
          // already closed
        }
      });
    },
    cancel() {
      cleanup?.();
    },
  });

  return new Response(stream, { headers: SSE_HEADERS });
}
