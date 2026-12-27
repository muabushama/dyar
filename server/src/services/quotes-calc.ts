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

export type AddendumKind = 'add' | 'deduct' | 'qty_adjust' | 'replace';

export function computeAddendumImpact(input: {
  kind: AddendumKind;
  quantity: string;
  unitPrice: string;
  costUnitPrice?: string;
  sourceQuantity?: string;
  sourceUnitPrice?: string;
  sourceCostUnitPrice?: string;
}): { quantity: string; lineSell: Money; lineCost: Money; estimatedProfit: Money } {
  const kind = input.kind;
  const unitPrice = moneyFromInput(input.unitPrice || '0');
  const unitCost = moneyFromInput(input.costUnitPrice || '0');
  const qty = moneyFromInput(input.quantity || '0');
  let signedQty = qty;
  let lineSell: Money;
  let lineCost: Money;
  if (kind === 'deduct') {
    signedQty = qty.startsWith('-') ? qty : moneyMul(qty, '-1');
    lineSell = moneyMul(signedQty, unitPrice);
    lineCost = moneyMul(signedQty, unitCost);
  } else if (kind === 'qty_adjust') {
    signedQty = qty;
    lineSell = moneyMul(signedQty, unitPrice);
    lineCost = moneyMul(signedQty, unitCost);
  } else if (kind === 'replace') {
    const oldSell = moneyMul(moneyFromInput(input.sourceQuantity || '0'), moneyFromInput(input.sourceUnitPrice || '0'));
    const oldCost = moneyMul(moneyFromInput(input.sourceQuantity || '0'), moneyFromInput(input.sourceCostUnitPrice || '0'));
    const nextSell = moneyMul(qty, unitPrice);
    const nextCost = moneyMul(qty, unitCost);
    lineSell = moneySub(nextSell, oldSell);
    lineCost = moneySub(nextCost, oldCost);
    signedQty = qty;
  } else {
    lineSell = moneyMul(qty, unitPrice);
    lineCost = moneyMul(qty, unitCost);
  }
  return {
    quantity: signedQty,
    lineSell,
    lineCost,
    estimatedProfit: moneySub(lineSell, lineCost),
  };
}
