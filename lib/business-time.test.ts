import assert from 'node:assert/strict';
import { cairoBusinessDate, datetimeLocalToIso, isoToDatetimeLocal } from './business-time.ts';

const iso = datetimeLocalToIso('2026-12-27T09:00');
assert.match(iso, /Z$/);
assert.equal(isoToDatetimeLocal(iso), '2026-12-27T09:00');

const half = datetimeLocalToIso('2026-12-27T09:30');
assert.equal(isoToDatetimeLocal(half), '2026-12-27T09:30');

const alreadyZoned = datetimeLocalToIso('2026-12-27T07:00:00.000Z');
assert.equal(isoToDatetimeLocal(alreadyZoned), '2026-12-27T09:00');
assert.match(cairoBusinessDate(new Date('2027-01-01T22:00:00Z')), /^\d{4}-\d{2}-\d{2}$/);

console.log('business-time tests passed');
