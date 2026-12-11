import { User } from '../models/user.js';
import { sessionCookie, sessionSubject } from '../services/auth.js';
import { ApiError } from './errors.js';

export function sessionUserId(req, secret) {
  const cookie = req.get('Cookie')?.split(';').map((entry) => entry.trim())
    .find((entry) => entry.startsWith(`${sessionCookie}=`));
  return cookie ? sessionSubject(cookie.slice(sessionCookie.length + 1), secret) : null;
}

export function authenticate(secret) {
  return async (req, res, next) => {
    const subject = sessionUserId(req, secret);
    const user = subject && await User.findById(subject);
    if (!user) throw new ApiError(401, 'AUTH_REQUIRED', 'Sign in to continue.');
    res.locals.user = user;
    next();
  };
}
