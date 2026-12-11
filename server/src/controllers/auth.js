import { login, publicUser, register, sessionCookie, sessionLifetime, signSession } from '../services/auth.js';

export function authController(secret, secure) {
  const options = { httpOnly: true, sameSite: 'strict', secure, path: '/api' };

  function startSession(res, user, status) {
    res.cookie(sessionCookie, signSession(user, secret), { ...options, maxAge: sessionLifetime * 1000 });
    res.status(status).json({ user: publicUser(user) });
  }

  return {
    async register(_req, res) {
      startSession(res, await register(res.locals.body), 201);
    },
    async login(_req, res) {
      startSession(res, await login(res.locals.body), 200);
    },
    session(_req, res) {
      res.json({ user: publicUser(res.locals.user) });
    },
    logout(_req, res) {
      res.clearCookie(sessionCookie, options).status(204).end();
    },
  };
}
