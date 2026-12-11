import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { User } from '../models/user.js';
import { ApiError } from '../middleware/errors.js';
import { id } from '../validation/schemas.js';

export const sessionCookie = 'nxttraceiq_session';
export const sessionLifetime = 60 * 60;
const tokenOptions = { issuer: 'nxttraceiq', audience: 'nxttraceiq-web' };
const hashCost = 12;
// Used for a bcrypt comparison when the supplied account does not exist.
const dummyHash = bcrypt.hash('unregistered-account', hashCost);

export function publicUser(user) {
  return { id: user.id, name: user.name, email: user.email };
}

export async function register({ email, name, password }) {
  await User.init();
  const passwordHash = await bcrypt.hash(password, hashCost);
  return User.create({ email, name, passwordHash });
}

export async function login({ email, password }) {
  const user = await User.findOne({ email }).select('+passwordHash');
  const matches = await bcrypt.compare(password, user?.passwordHash ?? await dummyHash);
  if (!user || !matches) {
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
  }
  return user;
}

export function signSession(user, secret) {
  return jwt.sign({}, secret, {
    ...tokenOptions, algorithm: 'HS256', subject: user.id, expiresIn: sessionLifetime,
  });
}

export function sessionSubject(token, secret) {
  try {
    const claims = jwt.verify(token, secret, { ...tokenOptions, algorithms: ['HS256'] });
    const parsed = id.safeParse(claims.sub);
    return parsed.success && Number.isInteger(claims.exp) ? parsed.data : null;
  } catch {
    return null;
  }
}
