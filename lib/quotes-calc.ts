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
