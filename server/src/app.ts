import cors from 'cors';
import express from 'express';
import { config } from './config.js';
import { HttpError } from './errors.js';
import { attachRequestId } from './middleware/auth.js';
import { adminRouter } from './routes/admin.js';
import { authRouter } from './routes/auth.js';
import { erpRouter } from './routes/erp.js';
import { assertPermission } from './auth/authorize.js';
import { loadAuthUser, readSessionToken } from './auth/session.js';

export function createApp() {
  const app = express();

  app.use(
    cors({
      origin: config.corsOrigin.split(',').map((value) => value.trim()),
      credentials: true,
      allowedHeaders: ['Content-Type', 'x-api-key', 'Authorization', 'x-request-id'],
    })
  );
  app.use(express.json({ limit: '10mb' }));
  app.use(attachRequestId);

  app.get('/health', (_req, res) => {
    res.json({ ok: true, service: 'dyar-api' });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/admin', adminRouter);

  app.use('/api', async (req, res, next) => {
    if (req.path.startsWith('/auth') || req.path.startsWith('/admin')) {
      next();
      return;
    }

    const token = readSessionToken(req);
    if (token) {
      try {
        req.authUser = await loadAuthUser(token);
        next();
        return;
      } catch (error) {
        next(error);
        return;
      }
    }

    const key = req.header('x-api-key');
    const isLegacyMachine = Boolean(key && key === config.apiSecret);
    const sensitiveLegacy =
      req.path.startsWith('/backup') ||
      req.path.startsWith('/accounts') ||
      req.path.startsWith('/data') ||
      req.path.startsWith('/reset-demo');

    if (sensitiveLegacy) {
      res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
      return;
    }

    if (isLegacyMachine) {
      next();
      return;
    }

    res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
  });

  app.use('/api', (req, res, next) => {
    if (!req.authUser) {
      next();
      return;
    }
    if (req.path === '/state' || req.path === '/backup' || req.path.startsWith('/accounts')) {
      try {
        if (req.path === '/state') assertPermission(req.authUser, 'erp.state.read');
        if (req.path === '/backup' && req.method === 'GET') assertPermission(req.authUser, 'backups.export');
        if (req.path === '/backup' && req.method !== 'GET') assertPermission(req.authUser, 'backups.restore');
        if (req.path.startsWith('/data')) assertPermission(req.authUser, 'backups.restore');
        if (req.path.startsWith('/reset-demo')) assertPermission(req.authUser, 'demo.reset');
        if (req.path.startsWith('/accounts')) assertPermission(req.authUser, 'users.read');
      } catch (error) {
        next(error);
        return;
      }
    }
    next();
  });

  app.use('/api', erpRouter);

  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found', code: 'NOT_FOUND' });
  });

  app.use(
    (err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      if (err instanceof HttpError) {
        res.status(err.status).json({ error: err.message, code: err.code });
        return;
      }
      console.error(err);
      res.status(500).json({ error: 'Internal server error', code: 'INTERNAL' });
    }
  );

  return app;
}
