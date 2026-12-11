import { join } from 'node:path';
import express from 'express';
import { databaseStatus } from './config/database.js';
import { authenticate } from './middleware/auth.js';
import { ApiError, handleError, notFound } from './middleware/errors.js';
import { protectBrowserWrites } from './middleware/inputs.js';
import { authRoutes } from './routes/auth.js';
import { healthRoutes } from './routes/health.js';
import { projectRoutes } from './routes/projects.js';

export function createApp({ getDatabaseStatus = databaseStatus, jwtSecret, secureCookies = false, activityOptions, publicOrigin, trustLoopbackProxy = false, clientDirectory } = {}) {
  const app = express();
  app.disable('x-powered-by');
  if (publicOrigin) app.set('public origin', publicOrigin);
  if (trustLoopbackProxy) app.set('trust proxy', 'loopback');
  app.use((_req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
    });
    next();
  });
  app.post('/api/projects/:projectId/contracts/:contractId/versions', express.json({ limit: '320kb' }));
  app.use(express.json({ limit: '64kb' }));
  app.use('/api', healthRoutes(getDatabaseStatus));

  const requireUser = authenticate(jwtSecret);
  app.use(['/api/auth', '/api/projects'], (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!jwtSecret) return next(new ApiError(503, 'AUTH_UNAVAILABLE', 'Set JWT_SECRET to enable account and project access.'));
    if (getDatabaseStatus() !== 'connected') {
      return next(new ApiError(503, 'DATABASE_UNAVAILABLE', 'Database unavailable. Try again shortly.'));
    }
    next();
  }, protectBrowserWrites);
  app.use('/api/auth', authRoutes({ jwtSecret, secureCookies, requireUser }));
  app.use('/api/projects', projectRoutes(requireUser, jwtSecret, activityOptions));
  if (clientDirectory) {
    app.use('/api', notFound);
    app.use(express.static(clientDirectory, { index: false, redirect: false }));
    app.get(['/', '/login', '/register', '/workspace', '/workspace/*page'], (_req, res, next) => {
      res.set('Cache-Control', 'no-cache');
      res.sendFile(join(clientDirectory, 'index.html'), (error) => { if (error) next(error); });
    });
  }
  app.use(notFound);
  app.use(handleError);
  return app;
}
