import cors from 'cors';
import express from 'express';
import { config } from './config.js';
import { HttpError } from './errors.js';
import { erpRouter } from './routes/erp.js';

export function createApp() {
  const app = express();

  app.use(
    cors({
      origin: config.corsOrigin.split(',').map((value) => value.trim()),
      allowedHeaders: ['Content-Type', 'x-api-key'],
    })
  );
  app.use(express.json({ limit: '10mb' }));

  app.get('/health', (_req, res) => {
    res.json({ ok: true, service: 'dyar-api' });
  });

  app.use('/api', (req, res, next) => {
    const key = req.header('x-api-key');
    if (!key || key !== config.apiSecret) {
      res.status(401).json({ error: 'Unauthorized', code: 'UNAUTHORIZED' });
      return;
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
