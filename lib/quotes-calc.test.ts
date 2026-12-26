import assert from 'node:assert/strict';
import { computePricingLine, sumMoney } from './quotes-calc.ts';

const live = computePricingLine({
  quantity: '2',
  materialCost: '10',
  laborCost: '4',
  otherCost: '1',
  sellingUnitPrice: '25',
  discountAmount: '5',
  taxAmount: '3',
});
assert.equal(live.unitCost, '15');
assert.equal(live.lineCost, '30');
assert.equal(live.lineSell, '45');
assert.equal(live.estimatedProfit, '15');
assert.equal(live.taxAmount, '3');
assert.equal(live.discountAmount, '5');
assert.equal(live.margin, '33.33');

const persisted = computePricingLine({
  quantity: '2',
  materialCost: '10',
  laborCost: '4',
  otherCost: '1',
  sellingUnitPrice: '25',
  discountAmount: '5',
  taxAmount: '3',
});
assert.equal(persisted.lineSell, live.lineSell);
assert.equal(persisted.lineCost, live.lineCost);
assert.equal(sumMoney([live.lineSell, persisted.taxAmount]), '48');

const typing = computePricingLine({
  quantity: '2',
  materialCost: '10.',
  laborCost: '4',
  otherCost: '0',
  sellingUnitPrice: '20',
  discountAmount: '0',
  taxAmount: '0',
});
assert.equal(typing.unitCost, '4');
assert.equal(typing.lineSell, '40');

console.log('quotes-calc live recalculation tests passed');
