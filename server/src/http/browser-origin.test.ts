import assert from 'node:assert/strict';
import { isAllowedBrowserOrigin } from './browser-origin.ts';

async function main() {
  const listed = {
    NODE_ENV: 'development',
    CORS_ORIGIN: 'http://localhost:3000,http://192.168.1.8:3000',
  };

  assert.equal(isAllowedBrowserOrigin('http://localhost:3000', listed), true);
  assert.equal(isAllowedBrowserOrigin('http://192.168.1.8:3000', listed), true);
  assert.equal(isAllowedBrowserOrigin('http://10.188.15.149:3000', listed), true);
  assert.equal(isAllowedBrowserOrigin('http://172.19.32.1:3000', listed), true);
  assert.equal(isAllowedBrowserOrigin('http://172.19.32.1:4000', listed), false);
  assert.equal(isAllowedBrowserOrigin('http://8.8.8.8:3000', listed), false);
  assert.equal(
    isAllowedBrowserOrigin('http://10.188.15.149:3000', { ...listed, NODE_ENV: 'production' }),
    false
  );
  assert.equal(
    isAllowedBrowserOrigin('http://localhost:3000', { ...listed, NODE_ENV: 'production' }),
    true
  );
  console.log('browser origin tests passed');
}

void main();
