import assert from 'node:assert/strict';
import { quantityAdd, quantityFromInput } from './quantity.ts';
import { moneyFromInput } from './money.ts';

function main() {
  assert.equal(quantityFromInput('1.2500'), '1.25');
  assert.equal(quantityFromInput('10.3333'), '10.3333');
  assert.throws(() => quantityFromInput('10.33333'));
  assert.throws(() => quantityFromInput(1.25));
  assert.equal(quantityAdd('1.1111', '2.2222'), '3.3333');
  assert.equal(moneyFromInput('1.12345'), '1.12345');
  assert.throws(() => quantityFromInput('1.12345'));
  console.log('quantity precision tests passed');
}

main();
