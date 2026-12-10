import * as client from 'openid-client';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { users } from '../db/schema.js';
import { writeAudit } from '../domain/context.js';
import { Rejection, requireThat } from '../domain/errors.js';

/**
 * Generic OpenID Connect sign-in (doc 12/16: independent IdP, CRM membership kept separate).
 * Works with Google Workspace, Microsoft Entra, Auth0, Keycloak, etc.
 */
let configPromise: Promise<client.Configuration> | undefined;

export const oidcEnabled = (env = process.env) => Boolean(env.OIDC_ISSUER && env.OIDC_CLIENT_ID);

export function oidcConfig(env = process.env) {
  requireThat(oidcEnabled(env), 'Single sign-on is not configured', 404);
  configPromise ??= client.discovery(new URL(env.OIDC_ISSUER!), env.OIDC_CLIENT_ID!, env.OIDC_CLIENT_SECRET || undefined)
    .catch((e) => { configPromise = undefined; throw e; });
  return configPromise;
}

export async function startOidc(redirectUri: string) {
  const config = await oidcConfig();
  const verifier = client.randomPKCECodeVerifier();
  const state = client.randomState();
  const nonce = client.randomNonce();
  const url = client.buildAuthorizationUrl(config, {
    redirect_uri: redirectUri, scope: 'openid email profile', state, nonce,
    code_challenge: await client.calculatePKCECodeChallenge(verifier), code_challenge_method: 'S256',
  });
  return { url: url.href, transaction: { verifier, state, nonce } };
}

export async function finishOidc(db: Db, currentUrl: URL, tx: { verifier: string; state: string; nonce: string }, now = Date.now()) {
  const config = await oidcConfig();
  const tokens = await client.authorizationCodeGrant(config, currentUrl, {
    pkceCodeVerifier: tx.verifier, expectedState: tx.state, expectedNonce: tx.nonce,
  });
  const claims = tokens.claims();
  requireThat(claims?.sub, 'Sign-in failed', 401);
  const email = typeof claims.email === 'string' ? claims.email.toLowerCase() : '';
  let [user] = await db.select().from(users).where(eq(users.oidcSubject, claims.sub));
  if (!user) {
    // First access binds the provider subject to an invited, active membership with a verified email.
    requireThat(email && claims.email_verified !== false, 'Your sign-in provider did not supply a verified email', 403);
    [user] = await db.update(users).set({ oidcSubject: claims.sub })
      .where(and(eq(sql`lower(${users.email})`, email), isNull(users.oidcSubject), eq(users.active, true))).returning();
    if (user) await writeAudit(db as never, user, 'session.firstAccess', user.id, now);
  }
  if (!user?.active) throw new Rejection('This account has no active CRM membership. Sign in with your invited email or contact your CRM administrator.', 403);
  await writeAudit(db as never, user, 'session.login', user.id, now, 'oidc');
  return user;
}
