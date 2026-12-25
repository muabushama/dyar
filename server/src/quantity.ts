/** Quantity strings independent of money rounding. Scale is 4 (numeric(18,4)). */

const QTY_RE = /^-?\d+(?:\.\d{1,4})?$/;

export type Quantity = string;

export function quantityFromInput(value: unknown): Quantity {
  if (typeof value === 'string' && QTY_RE.test(value.trim())) {
    return normalizeQuantity(value.trim());
  }
  throw new Error('Invalid quantity');
}

export function normalizeQuantity(value: string): Quantity {
  const negative = value.startsWith('-');
  const raw = negative ? value.slice(1) : value;
  const [wholePart, fracPart = ''] = raw.split('.');
  const whole = wholePart.replace(/^0+(?=\d)/, '') || '0';
  const frac = fracPart.slice(0, 4).replace(/0+$/, '');
  const normalized = frac ? `${whole}.${frac}` : whole;
  return negative && normalized !== '0' ? `-${normalized}` : normalized;
}

export function quantityAdd(a: Quantity, b: Quantity): Quantity {
  const scale = 4;
  return fromScaled(toScaled(a, scale) + toScaled(b, scale), scale);
}

function toScaled(value: string, scale: number): bigint {
  const negative = value.startsWith('-');
  const raw = negative ? value.slice(1) : value;
  const [whole, frac = ''] = raw.split('.');
  const padded = (frac + '0'.repeat(scale)).slice(0, scale);
  const asInt = BigInt((whole || '0') + padded);
  return negative ? -asInt : asInt;
}

function fromScaled(value: bigint, scale: number): Quantity {
  const negative = value < BigInt(0);
  const digits = (negative ? -value : value).toString().padStart(scale + 1, '0');
  const whole = digits.slice(0, digits.length - scale) || '0';
  const frac = scale ? digits.slice(-scale).replace(/0+$/, '') : '';
  const normalized = frac ? `${whole}.${frac}` : whole;
  return negative && normalized !== '0' ? `-${normalized}` : normalized;
}
