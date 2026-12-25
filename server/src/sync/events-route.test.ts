import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NextRequest } from 'next/server';
import { remoteSyncMode } from './policy.ts';
import { GET } from '../../../app/api/sync/events/route.ts';

const routePath = join(dirname(fileURLToPath(import.meta.url)), '../../../app/api/sync/events/route.ts');

async function main() {
  const previousDyar = process.env.DYAR_REMOTE_SYNC;
  const previousPublic = process.env.NEXT_PUBLIC_DYAR_REMOTE_SYNC;

  process.env.DYAR_REMOTE_SYNC = 'off';
  delete process.env.NEXT_PUBLIC_DYAR_REMOTE_SYNC;
  assert.equal(remoteSyncMode(), 'off');

  const source = readFileSync(routePath, 'utf8');
  const getAt = source.indexOf('export async function GET');
  const handler = source.slice(getAt);
  const guardAt = handler.indexOf("remoteSyncMode() !== 'sse'");
  const backendAt = handler.indexOf('await ensureDyarBackend');
  const sessionAt = handler.indexOf('startSseSession');
  assert.ok(getAt >= 0 && guardAt >= 0, 'Next.js SSE route must consult remoteSyncMode');
  assert.ok(guardAt < backendAt, '204 kill switch must run before ensureDyarBackend');
  assert.ok(guardAt < sessionAt, '204 kill switch must run before startSseSession');
  assert.match(handler, /status:\s*204/);

  const response = await GET(new NextRequest('http://localhost:3011/api/sync/events'));
  assert.equal(response.status, 204);
  assert.equal(response.body, null);

  process.env.DYAR_REMOTE_SYNC = 'poll';
  const poll = await GET(new NextRequest('http://localhost:3011/api/sync/events'));
  assert.equal(poll.status, 204);
  assert.equal(poll.body, null);

  if (previousDyar === undefined) delete process.env.DYAR_REMOTE_SYNC;
  else process.env.DYAR_REMOTE_SYNC = previousDyar;
  if (previousPublic === undefined) delete process.env.NEXT_PUBLIC_DYAR_REMOTE_SYNC;
  else process.env.NEXT_PUBLIC_DYAR_REMOTE_SYNC = previousPublic;

  console.log('isolated SSE route kill-switch tests passed');
}

void main();
