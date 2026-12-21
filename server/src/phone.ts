import { badRequest } from './errors.js';

export function normalizePhone(raw: string): string {
  const input = String(raw || '').trim();
  if (!input) throw badRequest('Phone is required');
  const hasPlus = input.startsWith('+');
  let digits = input.replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (!digits) throw badRequest('Invalid phone number');

  if (digits.startsWith('20') && digits.length >= 11) {
    return digits;
  }
  if (digits.startsWith('0') && digits.length >= 10 && digits.length <= 12) {
    return `20${digits.slice(1)}`;
  }
  if (!digits.startsWith('20') && digits.startsWith('1') && digits.length === 10) {
    return `20${digits}`;
  }
  if (hasPlus && digits.length >= 8) {
    return digits;
  }
  if (digits.length >= 8) {
    return digits;
  }
  throw badRequest('Invalid phone number');
}

export function uniqueNormalized(phones: string[]): string[] {
  return [...new Set(phones.map((phone) => normalizePhone(phone)))].sort();
}
