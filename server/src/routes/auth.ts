import { Router } from 'express';
import { z } from 'zod';
import { assertAuthenticated } from '../auth/authorize.js';
import { clearSessionCookie, setSessionCookie } from '../auth/session.js';
import { CORE_VALUE_KEYS } from '../core-values.js';
import { badRequest } from '../errors.js';
import { clientIp } from '../http/client-ip.js';
import { asyncRoute, requireSession } from '../middleware/auth.js';
import * as auth from '../services/auth.js';
import { acknowledgeCoreValues, coreValuesPayload } from '../services/core-values.js';

export const authRouter = Router();

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) throw badRequest('Invalid request');
  return result.data;
}

authRouter.post(
  '/login',
  asyncRoute(async (req, res) => {
    const body = parse(
      z.object({ username: z.string().min(1), password: z.string().min(1) }),
      req.body
    );
    const result = await auth.login({
      username: body.username,
      password: body.password,
      ip: clientIp(req),
      userAgent: req.header('user-agent') || undefined,
      requestId: req.requestId,
    });
    setSessionCookie(res, result.token);
    const payload: {
      user: ReturnType<typeof auth.publicUser>;
      coreValues: Awaited<ReturnType<typeof coreValuesPayload>>;
      token?: string;
    } = {
      user: auth.publicUser(result.user),
      coreValues: await coreValuesPayload(result.user.id),
    };
    if (process.env.NODE_ENV !== 'production' || process.env.DYAR_RETURN_SESSION_TOKEN === '1') {
      payload.token = result.token;
    }
    res.json(payload);
  })
);

authRouter.post(
  '/logout',
  requireSession,
  asyncRoute(async (req, res) => {
    const user = assertAuthenticated(req.authUser);
    await auth.logout(user.id, user.sessionId, req.requestId);
    clearSessionCookie(res);
    res.json({ ok: true });
  })
);

authRouter.get(
  '/me',
  requireSession,
  asyncRoute(async (req, res) => {
    const user = assertAuthenticated(req.authUser);
    res.json({
      user: auth.publicUser(user),
      coreValues: await coreValuesPayload(user.id),
    });
  })
);

authRouter.post(
  '/core-values/acknowledge',
  requireSession,
  asyncRoute(async (req, res) => {
    const user = assertAuthenticated(req.authUser);
    const body = parse(
      z.object({
        valuesVersion: z.string().min(1).optional(),
        keys: z.array(z.enum(CORE_VALUE_KEYS)).min(1),
      }),
      req.body
    );
    const coreValues = await acknowledgeCoreValues(
      user.id,
      { keys: body.keys, valuesVersion: body.valuesVersion },
      req.requestId
    );
    res.json({ ok: true, coreValues });
  })
);

authRouter.post(
  '/change-password',
  requireSession,
  asyncRoute(async (req, res) => {
    const user = assertAuthenticated(req.authUser);
    const body = parse(
      z.object({ currentPassword: z.string().min(1), nextPassword: z.string().min(12) }),
      req.body
    );
    await auth.changePassword(user.id, body.currentPassword, body.nextPassword, req.requestId);
    clearSessionCookie(res);
    res.json({ ok: true });
  })
);

authRouter.post(
  '/forgot-password',
  asyncRoute(async (req, res) => {
    const body = parse(z.object({ username: z.string().min(1) }), req.body);
    await auth.requestPasswordReset(body.username, req.requestId, clientIp(req));
    res.json({ ok: true });
  })
);

authRouter.post(
  '/reset-password',
  asyncRoute(async (req, res) => {
    const body = parse(
      z.object({ token: z.string().min(10), nextPassword: z.string().min(12) }),
      req.body
    );
    await auth.resetPassword(body.token, body.nextPassword, req.requestId);
    res.json({ ok: true });
  })
);
