import type { Hono } from 'hono';
import { deleteCookie, getSignedCookie, setCookie, setSignedCookie } from 'hono/cookie';
import * as oidc from 'openid-client';
import type { Pool } from 'pg';
import { digest, type Amr } from './amr.ts';
import { sessionCookie, type CloudEnv } from './session.ts';

const txCookie = '__Host-opentv-login';
const options = { httpOnly: true, secure: true, path: '/', sameSite: 'Lax' } as const;

export function registerOidc(app: Hono<CloudEnv>, db: Pool, amr: Amr, env: NodeJS.ProcessEnv, origin: string) {
  const { OIDC_CLIENT_ID, OIDC_CLIENT_SECRET, OIDC_ISSUER, OIDC_CALLBACK_URL, SESSION_SECRET } = env;
  if (!OIDC_CLIENT_ID || !OIDC_CLIENT_SECRET || !OIDC_ISSUER || !OIDC_CALLBACK_URL ||
      !SESSION_SECRET || SESSION_SECRET.length < 32 || new URL(OIDC_CALLBACK_URL).origin !== origin) {
    throw new Error('Invalid OIDC configuration');
  }
  let config: oidc.Configuration | undefined;
  async function provider() {
    return config ??= await oidc.discovery(new URL(OIDC_ISSUER!), OIDC_CLIENT_ID!, OIDC_CLIENT_SECRET!,
      undefined, { execute: [oidc.enableNonRepudiationChecks] });
  }

  app.get('/auth/login', async c => {
    const workspaceId = c.req.query('workspaceId');
    if (!workspaceId || !/^[\w-]+$/.test(workspaceId)) return c.body(null, 403);
    const verifier = oidc.randomPKCECodeVerifier();
    const state = oidc.randomState();
    const nonce = oidc.randomNonce();
    const location = oidc.buildAuthorizationUrl(await provider(), {
      redirect_uri: OIDC_CALLBACK_URL, scope: env.OIDC_SCOPES || 'openid', state, nonce,
      code_challenge_method: 'S256', code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
    });
    await setSignedCookie(c, txCookie, JSON.stringify({ workspaceId, verifier, state, nonce, expires: Date.now() + 300000 }),
      SESSION_SECRET, { ...options, maxAge: 300 });
    return c.redirect(location.href);
  });

  app.get(new URL(OIDC_CALLBACK_URL).pathname, async c => {
    const value = await getSignedCookie(c, SESSION_SECRET, txCookie);
    deleteCookie(c, txCookie, options);
    if (!value) return c.body(null, 403);
    const tx = JSON.parse(value);
    if (tx.expires <= Date.now()) return c.body(null, 403);
    const url = new URL(OIDC_CALLBACK_URL);
    url.search = new URL(c.req.url).search;
    const tokens = await oidc.authorizationCodeGrant(await provider(), url, {
      pkceCodeVerifier: tx.verifier, expectedNonce: tx.nonce, expectedState: tx.state, idTokenExpected: true,
    });
    const user = tokens.claims()?.sub;
    const actor = user && await amr.membership(user, tx.workspaceId);
    if (!actor) return c.body(null, 403);
    const secret = oidc.randomState();
    await db.query(`INSERT INTO tv_auth_sessions(session_sha256,auth_user_id,app_user_id,workspace_id,expires_at)
      VALUES ($1,$2,$3,$4,now() + interval '1 hour')`, [digest(secret), user, actor.appUserId, actor.workspaceId]);
    setCookie(c, sessionCookie, secret, { ...options, maxAge: 3600 });
    return c.redirect('/');
  });
}
