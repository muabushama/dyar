import cors from 'cors';
import express from 'express';
import { config } from './config.js';
import { isAllowedBrowserOrigin } from './http/browser-origin.js';
import { ZodError } from 'zod';
import { HttpError } from './errors.js';
import { attachRequestId, handleAuthError, requireSession } from './middleware/auth.js';
import { requireCsrf } from './middleware/csrf.js';
import { adminRouter } from './routes/admin.js';
import { authRouter } from './routes/auth.js';
import { crmRouter } from './routes/crm.js';
import { erpRouter } from './routes/erp.js';
import { syncRouter } from './routes/sync.js';
import { techRouter } from './routes/tech.js';
import { quotesRouter } from './routes/quotes.js';
import { projectsRouter } from './routes/projects.js';
import * as tech from './services/tech.js';
import { asyncRoute } from './middleware/auth.js';
import { publishFromHttpPath } from './sync/bus.js';
import { bindRequestSyncContext } from './sync/context.js';
import { assertTechMutationsAllowed } from './preview-guard.js';
import { effectiveUploadBytes } from './files/storage.js';
import { clearSessionCookie } from './auth/session.js';
import { query } from './db.js';
import { isolatedRuntimeEnabled } from './sync/isolated-identity.js';

function decodeUploadName(header: string | undefined, fallback: string): string {
  const raw = String(header || fallback);
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export function createApp() {
  const app = express();
  app.set('trust proxy', config.trustProxy);

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || isAllowedBrowserOrigin(origin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
      allowedHeaders: ['Content-Type', 'Authorization', 'x-request-id', 'x-dyar-mutation-id', 'x-dyar-filename'],
    })
  );
  app.use((req, res, next) => {
    if (
      req.method === 'POST' &&
      (/^\/api\/tech\/drawings\/[^/]+\/revisions$/.test(req.path) ||
        /^\/api\/tech\/surveys\/[^/]+\/documents$/.test(req.path))
    ) {
      return next();
    }
    return express.json({ limit: '10mb' })(req, res, next);
  });
  app.use(attachRequestId);
  app.use((req, res, next) => {
    bindRequestSyncContext();
    const originalEnd = res.end.bind(res);
    let published = false;
    res.end = function endWithSync(...args: Parameters<typeof originalEnd>) {
      if (!published) {
        published = true;
        const path = String(req.originalUrl || req.url || '').split('?')[0];
        try {
          const mutationId = req.header('x-dyar-mutation-id') || req.header('X-Dyar-Mutation-Id');
          publishFromHttpPath(path, res.statusCode, req.method, mutationId);
        } catch {
          // never fail the HTTP response because of fan-out
        }
      }
      return originalEnd(...args);
    } as typeof res.end;
    next();
  });
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  });

  app.get('/health', async (_req, res) => {
    const payload: { ok: true; service: string; isolated?: { db_name: string; db_user: string; server_addr: string | null } } = {
      ok: true,
      service: 'dyar-api',
    };
    if (isolatedRuntimeEnabled()) {
      const identity = await query<{ db_name: string; db_user: string; server_addr: string | null }>(
        `select current_database() as db_name, current_user as db_user, inet_server_addr()::text as server_addr`
      );
      payload.isolated = identity.rows[0];
    }
    res.json(payload);
  });

  app.use(requireCsrf);
  app.post(
    '/api/tech/drawings/:id/revisions',
    requireSession,
    (req, res, next) => {
      try {
        assertTechMutationsAllowed();
        next();
      } catch (error) {
        next(error);
      }
    },
    express.raw({
      type: '*/*',
      limit: (() => {
        try {
          return effectiveUploadBytes();
        } catch {
          return 1024 * 1024;
        }
      })(),
    }),
    asyncRoute(async (req, res) => {
      const filename = decodeUploadName(req.header('x-dyar-filename'), 'drawing.bin');
      const mime = String(req.header('content-type') || 'application/octet-stream');
      const notes = typeof req.query.notes === 'string' ? req.query.notes : undefined;
      const body = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body || []);
      res.status(201).json(
        await tech.addDrawingRevision(String(req.params.id), {
          originalName: filename,
          declaredMime: mime,
          body,
          notes,
        })
      );
    })
  );
  app.post(
    '/api/tech/surveys/:id/documents',
    requireSession,
    (req, res, next) => {
      try {
        assertTechMutationsAllowed();
        next();
      } catch (error) {
        next(error);
      }
    },
    express.raw({
      type: '*/*',
      limit: (() => {
        try {
          return effectiveUploadBytes();
        } catch {
          return 1024 * 1024;
        }
      })(),
    }),
    asyncRoute(async (req, res) => {
      const filename = decodeUploadName(req.header('x-dyar-filename'), 'survey.bin');
      const mime = String(req.header('content-type') || 'application/octet-stream');
      const body = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body || []);
      res.status(201).json(
        await tech.addSurveyDocument(String(req.params.id), {
          originalName: filename,
          declaredMime: mime,
          body,
        })
      );
    })
  );
  app.use('/api/auth', authRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/crm', requireSession, crmRouter);
  app.use('/api/tech', requireSession, techRouter);
  app.use('/api/quotes', requireSession, quotesRouter);
  app.use('/api/projects', requireSession, projectsRouter);
  app.use('/api/sync', requireSession, syncRouter);
  app.use('/api', requireSession, erpRouter);
  app.use(handleAuthError);

  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found', code: 'NOT_FOUND' });
  });

  app.use(
    (err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      if (err instanceof ZodError) {
        res.status(400).json({ error: err.issues[0]?.message || 'Invalid request', code: 'BAD_REQUEST' });
        return;
      }
      if (err instanceof HttpError) {
        if (err.status === 401) {
          clearSessionCookie(res);
        }
        res.status(err.status).json({
          error: err.message,
          code: err.code,
          ...(err.details || {}),
        });
        return;
      }
      console.error(err);
      res.status(500).json({ error: 'Internal server error', code: 'INTERNAL' });
    }
  );

  return app;
}
