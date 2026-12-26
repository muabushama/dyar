import { moneyAdd, moneyFromInput, moneyMul, moneySub, type Money } from '../money.js';
import { quantityFromInput } from '../quantity.js';

export type CostInputs = {
  quantity: string;
  materialCost: string;
  laborCost: string;
  otherCost: string;
  sellingUnitPrice: string;
  discountAmount: string;
  taxAmount: string;
};

export type LineTotals = {
  quantity: string;
  materialCost: Money;
  laborCost: Money;
  otherCost: Money;
  unitCost: Money;
  lineCost: Money;
  sellingUnitPrice: Money;
  lineSell: Money;
  discountAmount: Money;
  taxAmount: Money;
  estimatedProfit: Money;
};

export function computePricingLine(input: CostInputs): LineTotals {
  const quantity = quantityFromInput(input.quantity);
  const materialCost = moneyFromInput(input.materialCost || '0');
  const laborCost = moneyFromInput(input.laborCost || '0');
  const otherCost = moneyFromInput(input.otherCost || '0');
  const sellingUnitPrice = moneyFromInput(input.sellingUnitPrice || '0');
  const discountAmount = moneyFromInput(input.discountAmount || '0');
  const taxAmount = moneyFromInput(input.taxAmount || '0');
  const unitCost = moneyAdd(moneyAdd(materialCost, laborCost), otherCost);
  const lineCost = moneyMul(quantity, unitCost);
  const lineSell = moneySub(moneyMul(quantity, sellingUnitPrice), discountAmount);
  const estimatedProfit = moneySub(lineSell, lineCost);
  return {
    quantity,
    materialCost,
    laborCost,
    otherCost,
    unitCost,
    lineCost,
    sellingUnitPrice,
    lineSell,
    discountAmount,
    taxAmount,
    estimatedProfit,
  };
}

export function sumMoney(values: Money[]): Money {
  return values.reduce((acc, value) => moneyAdd(acc, value), '0');
}
