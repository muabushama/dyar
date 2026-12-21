import { badRequest } from './errors.js';

export interface PageQuery {
  limit: number;
  offset: number;
  q: string;
  sort: string;
  dir: 'asc' | 'desc';
}

export interface PageResult<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 100;

export function parsePage(
  input: Record<string, unknown>,
  allowedSort: string[],
  defaultSort: string
): PageQuery {
  const limitRaw = Number(input.limit ?? DEFAULT_LIMIT);
  const offsetRaw = Number(input.offset ?? 0);
  if (!Number.isFinite(limitRaw) || limitRaw < 1) throw badRequest('Invalid limit');
  if (!Number.isFinite(offsetRaw) || offsetRaw < 0) throw badRequest('Invalid offset');
  const sort = String(input.sort || defaultSort);
  if (!allowedSort.includes(sort)) throw badRequest('Invalid sort');
  const dir = String(input.dir || 'desc') === 'asc' ? 'asc' : 'desc';
  return {
    limit: Math.min(MAX_LIMIT, Math.floor(limitRaw)),
    offset: Math.floor(offsetRaw),
    q: String(input.q || '').trim(),
    sort,
    dir,
  };
}

export function pageResult<T>(items: T[], total: number, page: PageQuery): PageResult<T> {
  return { items, total, limit: page.limit, offset: page.offset };
}
