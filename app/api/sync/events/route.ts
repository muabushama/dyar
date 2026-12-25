import { NextRequest } from 'next/server';
import { ensureDyarBackend } from '@/lib/dyar-backend';
import { loadAuthUser, parseCookies, SESSION_COOKIE } from '../../../../server/src/auth/session';
import { assertRuntimeReady } from '../../../../server/src/readiness';
import { SSE_HEADERS, startSseSession } from '../../../../server/src/sync/sse';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const token =
    request.headers.get('authorization')?.replace(/^bearer\s+/i, '').trim() ||
    request.cookies.get(SESSION_COOKIE)?.value ||
    parseCookies(request.headers.get('cookie') || '')[SESSION_COOKIE] ||
    null;
  if (!token) {
    return new Response(JSON.stringify({ error: 'Authentication required', code: 'UNAUTHORIZED' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  let user;
  try {
    await ensureDyarBackend();
    await assertRuntimeReady();
    user = await loadAuthUser(token);
  } catch {
    return new Response(JSON.stringify({ error: 'Authentication required', code: 'UNAUTHORIZED' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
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
