import type { Response } from 'express';

export function markDeprecated(res: Response, successor: string): void {
  res.setHeader('Deprecation', 'true');
  res.setHeader('Link', `<${successor}>; rel="successor-version"`);
}
