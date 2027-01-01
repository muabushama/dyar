import assert from 'node:assert/strict';
import { resolveApiOrigin } from './api-origin.ts';

async function main() {
  const previous = process.env.NEXT_PUBLIC_API_URL;
  process.env.NEXT_PUBLIC_API_URL = 'http://localhost:4000';

  assert.equal(resolveApiOrigin({ hostname: 'localhost' }), 'http://localhost:4000');
  assert.equal(resolveApiOrigin({ hostname: '127.0.0.1' }), 'http://localhost:4000');
  assert.equal(resolveApiOrigin({ hostname: '10.188.15.149' }), '');
  assert.equal(resolveApiOrigin({ hostname: '172.19.32.1' }), '');
  assert.equal(resolveApiOrigin({ hostname: '192.168.1.8' }), '');

  if (previous === undefined) delete process.env.NEXT_PUBLIC_API_URL;
  else process.env.NEXT_PUBLIC_API_URL = previous;
  console.log('api origin tests passed');
}

void main();
