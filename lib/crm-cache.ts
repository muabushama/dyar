import { toQuery, type PageResult } from './module-api';
import { peekQueryCache } from './query-cache';

export function peekPage<T>(path: string, params: Record<string, string | number | boolean | null | undefined> = {}) {
  return peekQueryCache<PageResult<T>>(`${path}${toQuery(params)}`);
}

export function peekGet<T>(path: string) {
  return peekQueryCache<T>(path);
}
