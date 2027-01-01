import type { NextFunction, Request, Response } from 'express';
import { writeAudit } from '../auth/audit.js';
import { assertPermission } from '../auth/authorize.js';
import { runWithUser } from '../auth/context.js';
import { loadAuthUser, readSessionToken } from '../auth/session.js';
import type { AuthUser } from '../auth/types.js';
import { isCoreValuesExemptPath } from '../core-values.js';
import { coreValuesRequired, HttpError, unauthorized } from '../errors.js';
import { coreValuesPayload } from '../services/core-values.js';

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthUser;
      requestId?: string;
    }
  }
}

export function attachRequestId(req: Request, _res: Response, next: NextFunction): void {
  req.requestId = req.header('x-request-id') || crypto.randomUUID();
  next();
}

export async function optionalSession(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const token = readSessionToken(req);
    if (token) {
      req.authUser = await loadAuthUser(token);
    }
    next();
  } catch (error) {
    next(error);
  }
}

export async function requireSession(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const token = readSessionToken(req);
    if (!token) {
      throw unauthorized('Authentication required');
    }
    req.authUser = await loadAuthUser(token);
    const path = String(req.originalUrl || req.url || '').split('?')[0];
    const enforceCoreValues =
      process.env.NODE_ENV === 'production' ||
      process.env.DYAR_ISOLATED_TEST_DATABASE !== '1' ||
      process.env.DYAR_TEST_CORE_VALUES === '1';
    if (enforceCoreValues && !isCoreValuesExemptPath(path)) {
      const status = await coreValuesPayload(req.authUser.id);
      if (status.required) {
        throw coreValuesRequired({
          businessDate: status.businessDate,
          valuesVersion: status.valuesVersion,
          items: status.items,
        });
      }
    }
    runWithUser(req.authUser, () => next());
  } catch (error) {
    next(error);
  }
}

export function requirePermission(code: string) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      assertPermission(req.authUser, code);
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function asyncRoute(
  handler: (req: Request, res: Response) => Promise<void>
): (req: Request, res: Response, next: NextFunction) => void {
  return (req, res, next) => {
    handler(req, res).catch(next);
  };
}

export function handleAuthError(
  err: unknown,
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (err instanceof HttpError && (err.status === 401 || err.status === 403)) {
    writeAudit({
      actorUserId: req.authUser?.id,
      action: 'authz.denied',
      module: 'auth',
      requestId: req.requestId,
      result: 'failure',
      failureReason: err.code,
    }).catch(() => undefined);
  }
  next(err);
}
