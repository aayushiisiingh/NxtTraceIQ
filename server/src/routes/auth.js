import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { authController } from '../controllers/auth.js';
import { ApiError } from '../middleware/errors.js';
import { validate } from '../middleware/inputs.js';
import { loginInput, registrationInput } from '../validation/schemas.js';

export function authRoutes({ jwtSecret, secureCookies, requireUser }) {
  const router = Router();
  const controller = authController(jwtSecret, secureCookies);
  const limit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 25,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => next(new ApiError(429, 'RATE_LIMIT', 'Too many attempts. Try again later.')),
  });

  router.post('/register', limit, validate(registrationInput), controller.register);
  router.post('/login', limit, validate(loginInput), controller.login);
  router.get('/session', requireUser, controller.session);
  router.post('/logout', controller.logout);
  return router;
}
