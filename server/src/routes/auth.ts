import { Router } from 'express';
import { z } from 'zod';
import { assertAuthenticated } from '../auth/authorize.js';
import { clearSessionCookie, setSessionCookie } from '../auth/session.js';
import { badRequest } from '../errors.js';
import { asyncRoute, requireSession } from '../middleware/auth.js';
import * as auth from '../services/auth.js';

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
      ip: req.ip,
      userAgent: req.header('user-agent') || undefined,
      requestId: req.requestId,
    });
    setSessionCookie(res, result.token);
    res.json({ user: auth.publicUser(result.user), token: result.token });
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
    res.json({ user: auth.publicUser(user) });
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
    await auth.requestPasswordReset(body.username, req.requestId);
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
