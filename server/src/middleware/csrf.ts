import type { NextFunction, Request, Response } from 'express';
import { config } from '../config.js';
import { forbidden } from '../errors.js';

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function allowedOrigins(): string[] {
  return config.corsOrigin
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
}

function originAllowed(origin: string): boolean {
  return allowedOrigins().includes(origin);
}

export function requireCsrf(req: Request, _res: Response, next: NextFunction): void {
  try {
    if (!MUTATING.has(req.method.toUpperCase())) {
      next();
      return;
    }
    const bearer = req.header('authorization') || '';
    if (bearer.toLowerCase().startsWith('bearer ')) {
      next();
      return;
    }
    const origin = req.header('origin') || '';
    if (origin) {
      if (originAllowed(origin)) {
        next();
        return;
      }
      throw forbidden('CSRF validation failed');
    }
    const referer = req.header('referer') || '';
    if (referer) {
      try {
        const refererOrigin = new URL(referer).origin;
        if (originAllowed(refererOrigin)) {
          next();
          return;
        }
      } catch {
        throw forbidden('CSRF validation failed');
      }
      throw forbidden('CSRF validation failed');
    }
    if (process.env.NODE_ENV === 'production') {
      throw forbidden('CSRF validation failed');
    }
    next();
  } catch (error) {
    next(error);
  }
}
