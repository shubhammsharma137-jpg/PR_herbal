import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { transact } from '../db/client.js';
import { Rejection, requireThat } from '../domain/errors.js';
import { runCommand } from '../domain/commands.js';
import { runExport } from '../domain/exports.js';
import { toActor } from '../domain/context.js';
import { view } from '../domain/view.js';
import { changePassword, passwordLogin } from '../auth/login.js';
import { createSession, resolveSession, revokeSession, SESSION_COOKIE, ABSOLUTE_MS } from '../auth/sessions.js';
import { finishOidc, oidcEnabled, startOidc } from '../auth/oidc.js';
import { timingSafeEqual } from 'node:crypto';
import { desc, eq, count as countFn } from 'drizzle-orm';
import { leads } from '../db/schema.js';
import { importIndiaMartLead } from '../domain/leads.js';

export interface AppOptions {
  db: Db;
  origin: string;
  sessionSecret: string;
  /** Built web assets to serve in production (single origin, doc 16). */
  webRoot?: string;
  logger?: boolean | object;
  now?: () => number;
  /** 64 lowercase hex chars enables the IndiaMART push webhook. */
  indiaMartToken?: string;
  /** Sign-in attempts per IP per minute (default 10). */
  loginRateLimit?: number;
}

/** Security headers on every response (doc 11 legacy set, preserved). */
const SECURITY_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'",
};

type Session = NonNullable<Awaited<ReturnType<typeof resolveSession>>>;
declare module 'fastify' { interface FastifyRequest { session?: Session } }

export async function buildApp(opts: AppOptions) {
  const { db } = opts;
  const now = opts.now ?? Date.now;
  const secure = opts.origin.startsWith('https://');
  const loginMax = opts.loginRateLimit ?? 10;
  const app = Fastify({
    logger: opts.logger ?? false,
    bodyLimit: 180_000,
    trustProxy: true,
    // Never log cookies or auth headers (doc 12: redact logs).
  });

  await app.register(cookie, { secret: opts.sessionSecret });
  await app.register(rateLimit, { global: true, max: 300, timeWindow: '1 minute' });

  app.addHook('onSend', async (_req, reply) => { reply.headers(SECURITY_HEADERS); });

  app.setErrorHandler((error: Error & { statusCode?: number; code?: string }, req, reply) => {
    if (error instanceof Rejection) return reply.status(error.status).send({ error: error.message });
    if (error.statusCode === 429) return reply.status(429).send({ error: 'Too many requests. Slow down and retry.' });
    if (error.statusCode === 413) return reply.status(413).send({ error: 'Request is too large' });
    if (error.statusCode === 415 || error.code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE') return reply.status(415).send({ error: 'JSON required' });
    if (error.statusCode === 400) return reply.status(400).send({ error: 'Invalid JSON payload' });
    req.log.error({ err: { name: error.name, message: error.message, code: error.code } }, 'CRM request failure');
    return reply.status(503).send({ error: 'Workspace service unavailable' });
  });

  const meta = (req: FastifyRequest) => ({ ip: req.ip, userAgent: req.headers['user-agent'] });

  function setSessionCookie(reply: FastifyReply, token: string) {
    reply.setCookie(SESSION_COOKIE, token, { path: '/', httpOnly: true, secure, sameSite: 'lax', maxAge: ABSOLUTE_MS / 1000 });
  }

  /** Mutations require same-origin Origin (legacy) plus a per-session CSRF token (doc 12). */
  function checkOrigin(req: FastifyRequest) {
    requireThat(req.headers.origin === opts.origin, 'Invalid request origin', 403);
  }

  async function authenticate(req: FastifyRequest) {
    const session = await resolveSession(db, req.cookies[SESSION_COOKIE], now());
    requireThat(session, 'Sign in to open this workspace', 401);
    if (req.method === 'POST') {
      checkOrigin(req);
      requireThat(req.headers['x-csrf-token'] === session.session.csrf, 'Invalid request origin', 403);
    }
    req.session = session;
    return session;
  }

  // ------------------------------------------------------------------ health
  app.get('/api/health', async (_req, reply) => {
    await db.execute(sql`select 1`);
    return reply.send({ ok: true });
  });

  // ------------------------------------------------------------------ auth
  app.get('/api/auth/config', async () => ({ password: true, oidc: oidcEnabled() }));

  app.post('/api/auth/login', { config: { rateLimit: { max: loginMax, timeWindow: '1 minute' } } }, async (req, reply) => {
    checkOrigin(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const user = await passwordLogin(db, body.email, body.password, now());
    const { token, csrf } = await createSession(db, user.id, meta(req), now());
    setSessionCookie(reply, token);
    return { csrf, mustChangePassword: user.mustChangePassword };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    checkOrigin(req);
    await revokeSession(db, req.cookies[SESSION_COOKIE], now());
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  app.post('/api/auth/password', { config: { rateLimit: { max: loginMax, timeWindow: '1 minute' } } }, async (req, reply) => {
    const session = await authenticate(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    await changePassword(db, session.user.id, body.current, body.next, now());
    // Rotate: all sessions were revoked; issue a fresh one.
    const fresh = await createSession(db, session.user.id, meta(req), now());
    setSessionCookie(reply, fresh.token);
    return { csrf: fresh.csrf };
  });

  app.get('/api/auth/oidc/start', async (req, reply) => {
    const { url, transaction } = await startOidc(opts.origin + '/api/auth/oidc/callback');
    reply.setCookie('crm_oidc', JSON.stringify(transaction), { path: '/api/auth/oidc', httpOnly: true, secure, sameSite: 'lax', signed: true, maxAge: 600 });
    return reply.redirect(url);
  });

  app.get('/api/auth/oidc/callback', async (req, reply) => {
    const raw = req.cookies.crm_oidc ? req.unsignCookie(req.cookies.crm_oidc) : null;
    requireThat(raw?.valid && raw.value, 'Sign-in expired. Try again.', 401);
    reply.clearCookie('crm_oidc', { path: '/api/auth/oidc' });
    const user = await finishOidc(db, new URL(req.url, opts.origin), JSON.parse(raw.value), now());
    const { token } = await createSession(db, user.id, meta(req), now());
    setSessionCookie(reply, token);
    return reply.redirect('/');
  });

  // ------------------------------------------------------------------ workspace
  app.get('/api/state', async (req) => {
    const session = await authenticate(req);
    const actor = toActor(session.user);
    return transact(db, async (tx) => ({
      ...(await view(tx, actor, now())),
      csrf: session.session.csrf,
      mustChangePassword: session.user.mustChangePassword,
    }));
  });

  app.post('/api/command', async (req) => {
    const session = await authenticate(req);
    requireThat(!session.user.mustChangePassword, 'Change your temporary password first', 403);
    const body = (req.body ?? {}) as { action?: unknown; data?: unknown };
    const actor = toActor(session.user);
    const result = await transact(db, (tx) => runCommand({ tx, actor, now: now() }, body.action, body.data));
    return result ?? { ok: true };
  });

  // ------------------------------------------------------------------ exports (doc 11, Admin only, audited)
  app.post('/api/export', async (req, reply) => {
    const session = await authenticate(req);
    requireThat(!session.user.mustChangePassword, 'Change your temporary password first', 403);
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const file = await transact(db, (tx) => runExport(tx, toActor(session.user), body, now()));
    return reply.header('Content-Type', file.contentType)
      .header('Content-Disposition', 'attachment; filename="' + file.filename + '"').send(file.body);
  });

  // ------------------------------------------------------------------ IndiaMART (doc 11)
  const imToken = opts.indiaMartToken && /^[a-f0-9]{64}$/.test(opts.indiaMartToken) ? opts.indiaMartToken : null;
  const IM_PATH = '/api/integrations/indiamart';

  app.get(IM_PATH, async (req) => {
    const session = await authenticate(req);
    requireThat(session.user.role === 'Admin', 'Access denied', 403);
    const [stats] = await db.select({ received: countFn() }).from(leads).where(eq(leads.source, 'IndiaMART'));
    const [last] = await db.select({ at: leads.createdAt }).from(leads).where(eq(leads.source, 'IndiaMART')).orderBy(desc(leads.id)).limit(1);
    return { webhook: imToken ? opts.origin + IM_PATH + '/' + imToken : null, received: stats?.received ?? 0, lastReceived: last?.at ?? null };
  });

  app.post(IM_PATH + '/:token', { bodyLimit: 32_768, config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req) => {
    const token = String((req.params as { token: string }).token);
    // Constant-time comparison; unknown token looks like a missing route.
    requireThat(imToken && token.length === imToken.length && timingSafeEqual(Buffer.from(token), Buffer.from(imToken)), 'Route unavailable', 404);
    const body = req.body;
    requireThat(body && typeof body === 'object' && !Array.isArray(body), 'Object required', 400);
    const result = await transact(db, (tx) => importIndiaMartLead(tx, body as Record<string, unknown>, now()));
    return { status: 'success', duplicate: result.duplicate };
  });

  // ------------------------------------------------------------------ web app
  if (opts.webRoot && existsSync(opts.webRoot)) {
    await app.register(fastifyStatic, { root: path.resolve(opts.webRoot), wildcard: false });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) return reply.status(404).send({ error: 'Route unavailable' });
      return reply.sendFile('index.html');
    });
  } else {
    app.setNotFoundHandler((_req, reply) => reply.status(404).send({ error: 'Route unavailable' }));
  }

  return app;
}
