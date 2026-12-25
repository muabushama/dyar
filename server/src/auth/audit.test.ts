import assert from 'node:assert/strict';
import { auditUuid } from './audit.ts';

assert.equal(auditUuid('3'), null);
assert.equal(auditUuid('PRJ-03'), null);
assert.equal(auditUuid('11111111-1111-4111-8111-111111111111'), '11111111-1111-4111-8111-111111111111');
assert.equal(auditUuid(null), null);
console.log('audit uuid tests passed');
