import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.js';
import { createDb, createPool } from './db/client.js';
import { runMigrations } from './db/migrate.js';
import { seedReferenceData } from './db/seed.js';
import { bootstrapOwner } from './auth/login.js';
import { buildApp } from './http/app.js';
import { startScheduler } from './domain/jobs.js';

const config = loadConfig();
await runMigrations(config.DATABASE_URL);
const pool = createPool(config.DATABASE_URL);
const db = createDb(pool);
await seedReferenceData(db);
await bootstrapOwner(db, process.env);

const here = path.dirname(fileURLToPath(import.meta.url));
const app = await buildApp({
  db, origin: config.APP_ORIGIN, sessionSecret: config.SESSION_SECRET, loginRateLimit: config.LOGIN_RATE_LIMIT,
  indiaMartToken: process.env.INDIAMART_WEBHOOK_TOKEN,
  webRoot: config.WEB_ROOT ?? path.resolve(here, '../../web/dist'),
  logger: { level: config.LOG_LEVEL, redact: ['req.headers.cookie', 'req.headers.authorization', 'req.headers["x-csrf-token"]'] },
});

const stopScheduler = startScheduler(db, app.log);

const shutdown = async (signal: string) => {
  app.log.info({ signal }, 'shutting down');
  stopScheduler();
  await app.close();
  await pool.end();
  process.exit(0);
};
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

await app.listen({ port: config.PORT, host: '0.0.0.0' });
