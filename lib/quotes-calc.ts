import { moneyAdd, moneyDiv, moneyFromInput, moneyMul, moneySub, type Money } from './money';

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
  margin: Money;
};

function qty(value: string): string {
  try {
    return moneyFromInput(value || '0');
  } catch {
    return '0';
  }
}

function money(value: string, fallback = '0'): Money {
  try {
    return moneyFromInput(value || '0');
  } catch {
    try {
      return moneyFromInput(fallback || '0');
    } catch {
      return '0';
    }
  }
}

export function computePricingLine(input: CostInputs): LineTotals {
  const quantity = qty(input.quantity);
  const materialCost = money(input.materialCost);
  const laborCost = money(input.laborCost);
  const otherCost = money(input.otherCost);
  const sellingUnitPrice = money(input.sellingUnitPrice);
  const discountAmount = money(input.discountAmount);
  const taxAmount = money(input.taxAmount);
  const unitCost = moneyAdd(moneyAdd(materialCost, laborCost), otherCost);
  const lineCost = moneyMul(quantity, unitCost);
  const lineSell = moneySub(moneyMul(quantity, sellingUnitPrice), discountAmount);
  const estimatedProfit = moneySub(lineSell, lineCost);
  let margin: Money = '0';
  try {
    if (lineSell !== '0') margin = moneyDiv(moneyMul(estimatedProfit, '100'), lineSell, 2);
  } catch {
    margin = '0';
  }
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
    margin,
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
  const unitPrice = money(input.unitPrice);
  const unitCost = money(input.costUnitPrice || '0');
  const qty = money(input.quantity);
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
    const oldSell = moneyMul(money(input.sourceQuantity || '0'), money(input.sourceUnitPrice || '0'));
    const oldCost = moneyMul(money(input.sourceQuantity || '0'), money(input.sourceCostUnitPrice || '0'));
    lineSell = moneySub(moneyMul(qty, unitPrice), oldSell);
    lineCost = moneySub(moneyMul(qty, unitCost), oldCost);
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
