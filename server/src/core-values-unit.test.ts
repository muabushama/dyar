import assert from 'node:assert/strict';
import {
  CORE_VALUE_KEYS,
  CORE_VALUES,
  cairoBusinessDate,
  isCoreValuesExemptPath,
  sameValueKeys,
} from './core-values.ts';

assert.equal(CORE_VALUES.length, 5);
assert.equal(CORE_VALUES[0].enTitle, 'Passion for Excellence');
assert.equal(CORE_VALUES[0].enSubtitle, 'Quality without compromise');
assert.equal(CORE_VALUES[1].enTitle, 'Creativity & Innovation');
assert.equal(CORE_VALUES[2].enTitle, 'Customer Centricity');
assert.equal(CORE_VALUES[3].enTitle, 'Ownership & Accountability');
assert.equal(CORE_VALUES[4].enTitle, 'Integrity');
assert.equal(CORE_VALUES[4].enSubtitle, 'Trust in every commitment');
assert.equal(CORE_VALUES[0].arTitle, 'شغف بالتميّز');
assert.equal(CORE_VALUES[1].arTitle, 'الإبداع والابتكار');
assert.equal(CORE_VALUES[2].arTitle, 'التركيز على العميل');
assert.equal(CORE_VALUES[3].arTitle, 'الملكية والمساءلة');
assert.equal(CORE_VALUES[4].arTitle, 'النزاهة');
assert.equal(cairoBusinessDate(new Date('2027-01-01T20:00:00Z')), '2027-01-01');
assert.equal(cairoBusinessDate(new Date('2027-01-01T22:00:00Z')), '2027-01-02');
assert.equal(sameValueKeys([...CORE_VALUE_KEYS]), true);
assert.equal(sameValueKeys(['passion']), false);
assert.equal(isCoreValuesExemptPath('/api/auth/me'), true);
assert.equal(isCoreValuesExemptPath('/api/auth/logout'), true);
assert.equal(isCoreValuesExemptPath('/api/auth/core-values/acknowledge'), true);
assert.equal(isCoreValuesExemptPath('/api/state'), false);
assert.equal(isCoreValuesExemptPath('/api/crm/customers'), false);
console.log('core-values unit tests passed');
