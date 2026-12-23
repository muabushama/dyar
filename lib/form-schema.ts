import { z } from 'zod';

export function blankToUndefined(value: unknown): unknown {
  if (value == null) return undefined;
  if (typeof value === 'string' && value.trim() === '') return undefined;
  return value;
}

export const optionalText = z.preprocess(blankToUndefined, z.string().trim().min(1).optional());
export const optionalUuid = z.preprocess(blankToUndefined, z.string().uuid().optional());
export const optionalDate = z.preprocess(blankToUndefined, z.string().min(1).optional());

export function requiredText(message: string) {
  return z.string().trim().min(1, message);
}

export function positiveDecimal(message: string) {
  return z
    .string()
    .trim()
    .min(1, message)
    .refine((value) => /^(?:\d+)(?:\.\d+)?$/.test(value) && Number(value) > 0, message);
}

export function optionalPositiveDecimal(message: string) {
  return z.preprocess(blankToUndefined, z.string().trim().refine((value) => {
    if (value == null || value === '') return true;
    return /^(?:\d+)(?:\.\d+)?$/.test(String(value)) && Number(value) > 0;
  }, message).optional());
}
