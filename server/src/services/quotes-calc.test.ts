import assert from 'node:assert/strict';
import { computePricingLine, sumMoney } from './quotes-calc.ts';
import { moneyDiv, moneyPercentOf } from '../money.ts';
import { shape } from './quote-pdf.ts';

assert.equal(computePricingLine({
  quantity: '2',
  materialCost: '10.5',
  laborCost: '4.5',
  otherCost: '1',
  sellingUnitPrice: '20',
  discountAmount: '0',
  taxAmount: '0',
}).lineCost, '32');

assert.equal(computePricingLine({
  quantity: '2',
  materialCost: '10',
  laborCost: '0',
  otherCost: '0',
  sellingUnitPrice: '25',
  discountAmount: '5',
  taxAmount: '0',
}).lineSell, '45');

assert.equal(sumMoney(['1.10', '2.20', '3.30']), '6.6');
assert.equal(moneyPercentOf('1000', '25'), '250');
assert.equal(moneyDiv('10', '4', 2), '2.5');

const mixed = shape('عرض QT-2026-041 بقيمة 1,485,000 ج.م');
assert.ok(mixed.length > 0);
assert.match(mixed, /QT-2026-041/);
assert.match(mixed, /1,485,000/);
assert.doesNotMatch(mixed, /000,584,1/);

console.log('quotes-calc tests passed');
