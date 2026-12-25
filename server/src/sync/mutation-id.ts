export const MUTATION_ID_HEADER = 'x-dyar-mutation-id';

const MUTATION_ID_RE = /^[0-9A-Za-z._:-]{8,80}$/;

export function parseMutationId(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return MUTATION_ID_RE.test(trimmed) ? trimmed : undefined;
}
