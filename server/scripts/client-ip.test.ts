import assert from 'node:assert/strict';
import type { IncomingMessage } from 'node:http';
import { Readable } from 'node:stream';
import express from 'express';
import { bindClientIpFromNodeHttp } from '../src/http/client-ip-bind.js';
import {
  attachRemoteAddress,
  clientIp,
  currentClientIp,
  loginRateKey,
  normalizeIp,
  parseTrustProxy,
  prepareAdapterRequest,
  runWithClientIp,
} from '../src/http/client-ip.js';

function socketlessRequest(headers: IncomingMessage['headers'] = {}): IncomingMessage {
  const req = Readable.from([]) as IncomingMessage;
  req.method = 'POST';
  req.url = '/api/auth/login';
  req.headers = headers;
  return req;
}

function asExpressRequest(app: express.Express, node: IncomingMessage): express.Request {
  const req = node as express.Request;
  Object.setPrototypeOf(req, Object.getPrototypeOf(app.request));
  req.app = app;
  return req;
}

function readReqIp(app: express.Express, node: IncomingMessage): { threw: boolean; ip?: string } {
  const req = asExpressRequest(app, node);
  try {
    return { threw: false, ip: req.ip };
  } catch {
    return { threw: true };
  }
}

function testNormalizeAndKeys() {
  assert.equal(normalizeIp('  ::ffff:127.0.0.1  '), '127.0.0.1');
  assert.equal(normalizeIp('[::1]'), '::1');
  assert.equal(normalizeIp('10.0.0.1/32'), undefined);
  assert.equal(loginRateKey(undefined, 'Admin'), 'unknown:admin');
  assert.equal(loginRateKey('127.0.0.1', 'Admin'), '127.0.0.1:admin');
  assert.equal(parseTrustProxy(undefined), false);
  assert.equal(parseTrustProxy('false'), false);
  assert.equal(parseTrustProxy('true'), 1);
  assert.equal(parseTrustProxy('2'), 2);
}

function testSocketlessReqIpThrows() {
  const app = express();
  app.set('trust proxy', false);
  const result = readReqIp(app, socketlessRequest());
  assert.equal(result.threw, true, 'adapter-shaped requests must not use a TCP socket');
}

function testClientIpNeverThrows() {
  const app = express();
  app.set('trust proxy', false);
  const req = asExpressRequest(app, socketlessRequest());
  assert.equal(clientIp(req), undefined);
}

function testAttachWithoutPeerDoesNotThrow() {
  const app = express();
  app.set('trust proxy', false);
  const node = socketlessRequest({ 'x-forwarded-for': '198.51.100.4' });
  attachRemoteAddress(node);
  const result = readReqIp(app, node);
  assert.equal(result.threw, false);
  assert.notEqual(result.ip, '198.51.100.4');
}

function testAdapterPeerIpWithoutTrustingXff() {
  const app = express();
  app.set('trust proxy', false);
  const node = socketlessRequest({ 'x-forwarded-for': '203.0.113.9' });
  runWithClientIp('127.0.0.1', () => {
    prepareAdapterRequest(node);
  });
  const result = readReqIp(app, node);
  assert.equal(result.threw, false);
  assert.equal(result.ip, '127.0.0.1');
  const req = asExpressRequest(app, node);
  assert.equal(clientIp(req), '127.0.0.1');
}

function testTrustProxyHonorsForwarded() {
  const app = express();
  app.set('trust proxy', 1);
  const node = socketlessRequest({ 'x-forwarded-for': '203.0.113.9' });
  attachRemoteAddress(node, '10.0.0.1');
  const result = readReqIp(app, node);
  assert.equal(result.threw, false);
  assert.equal(result.ip, '203.0.113.9');
  const req = asExpressRequest(app, node);
  assert.equal(clientIp(req), '203.0.113.9');
}

function testAlsIsolation() {
  assert.equal(currentClientIp(), undefined);
  runWithClientIp('192.0.2.10', () => {
    assert.equal(currentClientIp(), '192.0.2.10');
  });
  assert.equal(currentClientIp(), undefined);
}

function testBindIsIdempotent() {
  bindClientIpFromNodeHttp();
  bindClientIpFromNodeHttp();
}

testNormalizeAndKeys();
testSocketlessReqIpThrows();
testClientIpNeverThrows();
testAttachWithoutPeerDoesNotThrow();
testAdapterPeerIpWithoutTrustingXff();
testTrustProxyHonorsForwarded();
testAlsIsolation();
testBindIsIdempotent();
console.log(
  JSON.stringify({
    ok: true,
    tests: [
      'normalize-and-keys',
      'socketless-req-ip-throws',
      'client-ip-never-throws',
      'attach-without-peer-does-not-throw',
      'adapter-peer-ip-ignores-xff',
      'trust-proxy-honors-forwarded',
      'als-isolation',
      'bind-idempotent',
    ],
  })
);
