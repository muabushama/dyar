import { dyarRequest, type DyarRequestInit } from './dyar-api';

export interface PageResult<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
  kpis?: Record<string, string | number>;
}

export function toQuery(params: Record<string, string | number | boolean | null | undefined> = {}): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

export async function fetchPage<T>(
  path: string,
  params: Record<string, string | number | boolean | null | undefined> = {},
  init: DyarRequestInit = {}
): Promise<PageResult<T>> {
  return dyarRequest<PageResult<T>>(`${path}${toQuery(params)}`, init);
}
