import { Router } from 'express';
import { asyncRoute } from '../middleware/auth.js';
import { revisionPayload } from '../sync/revision.js';
import { remoteSyncMode } from '../sync/policy.js';
import { SSE_HEADERS, startSseSession } from '../sync/sse.js';
import { readSessionToken } from '../auth/session.js';
import { unauthorized } from '../errors.js';

export const syncRouter = Router();

syncRouter.get('/config', (_req, res) => {
  res.json({ remoteSync: remoteSyncMode() });
});

syncRouter.get(
  '/revision',
  asyncRoute(async (req, res) => {
    if (!req.authUser) throw unauthorized('Authentication required');
    res.json(revisionPayload(req.authUser));
  })
);

syncRouter.get(
  '/events',
  asyncRoute(async (req, res) => {
    if (remoteSyncMode() !== 'sse') {
      res.status(204).end();
      return;
    }
    const token = readSessionToken(req);
    if (!token || !req.authUser) throw unauthorized('Authentication required');
    const user = req.authUser;
    req.socket.setTimeout(0);
    res.writeHead(200, SSE_HEADERS);
    res.flushHeaders?.();
    const cleanup = startSseSession(
      user,
      token,
      (chunk) => {
        res.write(chunk);
      },
      () => {
        res.end();
      }
    );
    req.on('close', cleanup);
  })
);
