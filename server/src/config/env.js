import { z } from 'zod';

const configuration = z.object({
  HOST: z.string().trim().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  PUBLIC_ORIGIN: z.string().url().refine((value) => {
    const url = URL.parse(value);
    return url?.protocol === 'https:' && url.origin === value;
  }, 'Use the exact HTTPS origin without a trailing slash.').optional(),
  TRUST_LOOPBACK_PROXY: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  JWT_SECRET: z.string().min(32).optional(),
  MONGODB_URI: z.string().trim().regex(/^mongodb(?:\+srv)?:\/\/[^/\s]+/).optional(),
});

export function readConfig(input = process.env) {
  const result = configuration.safeParse(input);
  if (!result.success) {
    const fields = result.error.issues.map(({ path }) => path.join('.')).join(', ');
    throw new Error(`Invalid environment configuration: ${fields}`);
  }
  return result.data;
}
