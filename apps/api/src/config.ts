import { z } from 'zod';

/** Runtime configuration (doc 17). Fails fast on missing or weak secrets. */
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  APP_ORIGIN: z.string().url(),
  DATABASE_URL: z.string().min(1),
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters'),
  WEB_ROOT: z.string().optional(),
  /** Sign-in attempts per IP per minute (doc 12 rate limiting). */
  LOGIN_RATE_LIMIT: z.coerce.number().int().min(1).max(10000).default(10),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    throw new Error('Invalid configuration: ' + parsed.error.issues.map((i) => i.path.join('.') + ' ' + i.message).join('; '));
  }
  if (parsed.data.NODE_ENV === 'production' && !parsed.data.APP_ORIGIN.startsWith('https://')) {
    throw new Error('APP_ORIGIN must use https in production');
  }
  return parsed.data;
}
