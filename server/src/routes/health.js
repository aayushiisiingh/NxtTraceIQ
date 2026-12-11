import { Router } from 'express';

export function healthRoutes(getDatabaseStatus) {
  const router = Router();
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  router.get('/health', (_req, res) => res.json({ status: 'ok' }));
  router.get('/ready', (_req, res) => {
    const database = getDatabaseStatus();
    const ready = database === 'connected';
    res.status(ready ? 200 : 503).json({ status: ready ? 'ready' : 'unavailable', database });
  });
  return router;
}
