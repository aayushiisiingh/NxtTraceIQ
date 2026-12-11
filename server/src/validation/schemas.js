import { z } from 'zod';
import { projectRoles } from '../models/project.js';

const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
const password = z.string().min(1).refine(
  (value) => Buffer.byteLength(value, 'utf8') <= 72,
  'Password exceeds bcrypt’s 72-byte limit.',
);
export const id = z.string().regex(/^[0-9a-f]{24}$/i, 'Invalid ID.').toLowerCase();

export const loginInput = z.strictObject({ email, password });
export const registrationInput = loginInput.extend({
  name: z.string().trim().min(1).max(80),
  password: password.refine((value) => value.length >= 12, 'Use at least 12 characters.'),
});
export const projectInput = z.strictObject({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(500).optional(),
});
export const projectUpdate = projectInput.partial().refine(
  (value) => Object.keys(value).length > 0,
  'Provide at least one project field.',
);
export const projectParams = z.object({ projectId: id });
export const memberInput = z.strictObject({ email, role: z.enum(projectRoles) });
export const memberParams = projectParams.extend({ userId: id });
