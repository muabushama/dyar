/** Exact decimal strings for money. Never use IEEE-754 for financial values. */

const MONEY_RE = /^-?\d+(?:\.\d+)?$/;

export type Money = string;

export function moneyFromInput(value: unknown): Money {
  if (typeof value === 'string' && MONEY_RE.test(value.trim())) {
    return normalizeMoney(value.trim());
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return normalizeMoney(value.toFixed(6).replace(/0+$/, '').replace(/\.$/, ''));
  }
  throw new Error('Invalid monetary value');
}

export function normalizeMoney(value: string): Money {
  const negative = value.startsWith('-');
  const raw = negative ? value.slice(1) : value;
  const [wholePart, fracPart = ''] = raw.split('.');
  const whole = wholePart.replace(/^0+(?=\d)/, '') || '0';
  const frac = fracPart.replace(/0+$/, '');
  const normalized = frac ? `${whole}.${frac}` : whole;
  return negative && normalized !== '0' ? `-${normalized}` : normalized;
}

export function moneyAdd(a: Money, b: Money): Money {
  const scale = Math.max(decimals(a), decimals(b));
  return fromScaled(toScaled(a, scale) + toScaled(b, scale), scale);
}

export function moneySub(a: Money, b: Money): Money {
  const scale = Math.max(decimals(a), decimals(b));
  return fromScaled(toScaled(a, scale) - toScaled(b, scale), scale);
}

export function moneyMul(a: Money, b: Money): Money {
  const sa = decimals(a);
  const sb = decimals(b);
  return fromScaled(toScaled(a, sa) * toScaled(b, sb), sa + sb);
}

export function moneyDiv(a: Money, b: Money, scale = 6): Money {
  const divisor = toScaled(b, scale);
  if (divisor === BigInt(0)) throw new Error('Division by zero');
  return fromScaled((toScaled(a, scale) * pow10(scale)) / divisor, scale);
}

function pow10(exp: number): bigint {
  let n = BigInt(1);
  for (let i = 0; i < exp; i += 1) n *= BigInt(10);
  return n;
}

export function moneyFormat(value: Money | number | null | undefined, locale: string, decimals?: number): string {
  if (value === null || value === undefined || value === '') return '—';
  const text = typeof value === 'number' ? moneyFromInput(value) : String(value);
  if (!MONEY_RE.test(text)) return '—';
  const [whole, frac = ''] = text.replace(/^-/, '').split('.');
  const sign = text.startsWith('-') ? '-' : '';
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, locale.startsWith('ar') ? '٬' : ',');
  if (decimals === undefined) {
    return frac ? `${sign}${grouped}.${frac}` : `${sign}${grouped}`;
  }
  const shown = (frac + '000000').slice(0, decimals);
  return `${sign}${grouped}.${shown}`;
}

export function quantityFormat(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  const text = String(value).trim();
  if (!MONEY_RE.test(text)) return text || '—';
  return text.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
}

export function staffNet(member: {
  basic: Money | number | null;
  siteAllow: Money | number | null;
  incentive: Money | number | null;
  bonus: Money | number | null;
  deduct: Money | number | null;
}): Money | null {
  const fields = [member.basic, member.siteAllow, member.incentive, member.bonus, member.deduct];
  if (fields.every((value) => value === null || value === undefined || value === '')) {
    return null;
  }
  const zero = '0';
  const asMoney = (value: Money | number | null) => {
    if (value === null || value === undefined || value === '') return zero;
    try {
      return moneyFromInput(value);
    } catch {
      return zero;
    }
  };
  return moneySub(
    moneyAdd(
      moneyAdd(moneyAdd(asMoney(member.basic), asMoney(member.siteAllow)), asMoney(member.incentive)),
      asMoney(member.bonus)
    ),
    asMoney(member.deduct)
  );
}

function decimals(value: string): number {
  const idx = value.indexOf('.');
  return idx === -1 ? 0 : value.length - idx - 1;
}

function toScaled(value: string, scale: number): bigint {
  const negative = value.startsWith('-');
  const raw = negative ? value.slice(1) : value;
  const [whole, frac = ''] = raw.split('.');
  const padded = (frac + '0'.repeat(scale)).slice(0, scale);
  const asInt = BigInt((whole || '0') + padded);
  return negative ? -asInt : asInt;
}

function fromScaled(value: bigint, scale: number): Money {
  const negative = value < BigInt(0);
  const digits = (negative ? -value : value).toString().padStart(scale + 1, '0');
  const whole = digits.slice(0, digits.length - scale) || '0';
  const frac = scale ? digits.slice(-scale).replace(/0+$/, '') : '';
  const normalized = frac ? `${whole}.${frac}` : whole;
  return negative && normalized !== '0' ? `-${normalized}` : normalized;
}
