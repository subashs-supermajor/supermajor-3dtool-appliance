// Sign-in sessions and the checks the API routes use.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { findAccountByEmail, findAccountById, verifyPassword } from './accounts.js';

export const SESSION_COOKIE = 'sm_session';
const DAY_SECONDS = 24 * 60 * 60;

/** Sites on another address that may use this API while signed in (comma-separated). */
export const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

let secret = process.env.AUTH_SECRET || '';
if (secret.length < 32) {
  if (secret) console.error('[auth] AUTH_SECRET is too short: use at least 32 characters.');
  // Each serverless instance would invent its own, so sign-in stays off there.
  secret = process.env.VERCEL ? '' : randomBytes(32).toString('hex');
  console.warn(
    secret
      ? '[auth] AUTH_SECRET is not set: everyone is signed out when this server restarts.'
      : '[auth] AUTH_SECRET is not set: nobody can sign in until it is.'
  );
}
export const authConfigured = () => Boolean(secret);

const sign = (text) => createHmac('sha256', secret).update(text).digest('base64url');

const safeEqual = (a, b) => {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && timingSafeEqual(left, right);
};

// Part of every session: changing the password or role ends the open ones.
const accountStamp = (account) => sign(`stamp|${account.id}|${account.role}|${account.passwordHash || ''}`).slice(0, 22);

export function createSessionToken(account, lifetimeSeconds, now = Date.now()) {
  const body = Buffer.from(
    JSON.stringify({ sub: account.id, stamp: accountStamp(account), exp: Math.floor(now / 1000) + lifetimeSeconds })
  ).toString('base64url');
  return `${body}.${sign(`session|${body}`)}`;
}

/** The account a session belongs to, or null when it isn't valid (any more). */
export function readSessionToken(token, now = Date.now()) {
  if (!secret || typeof token !== 'string') return null;
  const [body, signature, extra] = token.split('.');
  if (!body || !signature || extra !== undefined || !safeEqual(signature, sign(`session|${body}`))) return null;
  const session = JSON.parse(Buffer.from(body, 'base64url').toString('utf-8'));
  if (!(session.exp * 1000 > now)) return null;
  const account = findAccountById(session.sub);
  if (!account || account.disabled || !safeEqual(session.stamp, accountStamp(account))) return null;
  return account;
}

const readCookie = (req, name) => {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return undefined;
};

const cookieOptions = (req) => {
  const https = req.secure || String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
  // A frontend on another site only gets its cookie back with SameSite=None.
  const crossSite = ALLOWED_ORIGINS.length > 0 && https;
  return { httpOnly: true, path: '/api', secure: https, sameSite: crossSite ? 'none' : 'lax' };
};

export function startSession(req, res, account, remember) {
  const lifetime = remember ? 30 * DAY_SECONDS : DAY_SECONDS;
  res.cookie(SESSION_COOKIE, createSessionToken(account, lifetime), {
    ...cookieOptions(req),
    ...(remember ? { maxAge: lifetime * 1000 } : {}),
  });
}

export const endSession = (req, res) => res.clearCookie(SESSION_COOKIE, cookieOptions(req));

/** Route check: signed in, and with one of `roles` when any are given. */
export const requireAccount = (...roles) => (req, res, next) => {
  const account = readSessionToken(readCookie(req, SESSION_COOKIE));
  if (!account) return res.status(401).json({ code: 'SIGNED_OUT', error: 'Sign in to continue.' });
  if (roles.length && !roles.includes(account.role)) {
    return res.status(403).json({ code: 'FORBIDDEN', error: 'Your account is not allowed to do this.' });
  }
  req.account = account;
  next();
};

/**
 * Blocks requests another website makes with a signed-in visitor's cookie. A
 * page can't add this header to a request to another site without CORS approval.
 */
export const requireAppRequest = (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || req.get('x-requested-with') === 'supermajor') return next();
  return res.status(403).json({ code: 'FORBIDDEN', error: 'This request did not come from the Super Major app.' });
};

export async function checkPasswordLogin(email, password) {
  const account = findAccountByEmail(email);
  const ok = await verifyPassword(password, account?.passwordHash);
  return ok && !account.disabled ? account : null;
}

/** The verified email behind a Google access token issued to this app, or null. */
export async function googleEmail(accessToken) {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const res = await fetch('https://oauth2.googleapis.com/tokeninfo', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ access_token: accessToken }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) return null;
  const info = await res.json();
  // Without the audience check, a token given to any other site would work here.
  if (!clientId || info.aud !== clientId) return null;
  return String(info.email_verified) === 'true' && info.email ? info.email : null;
}
