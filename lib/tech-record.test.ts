import assert from 'node:assert/strict';
import { matchesTechRecord, monthBounds, shiftMonth } from './tech-record.ts';

assert.equal(matchesTechRecord('BOQ-004', 'uuid', 'BOQ-004'), true);
assert.equal(matchesTechRecord('42', 42, 'DRQ-1'), true);
assert.equal(matchesTechRecord('SRV-003', 'other'), false);
assert.equal(matchesTechRecord(null, 'a'), false);

const bounds = monthBounds('2026-12');
assert.equal(bounds.from, '2026-12-01');
assert.equal(bounds.to, '2027-01-01');
assert.equal(shiftMonth('2026-12', 1), '2027-01');
assert.equal(shiftMonth('2026-01', -1), '2025-12');
console.log('tech-record tests passed');
