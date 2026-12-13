import crypto from 'node:crypto';
import type express from 'express';
import type { UserRole } from '../src/types.ts';

export const SESSION_COOKIE_NAME = 'ouz_admin_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

const ephemeralSecret = crypto.randomBytes(32);

export interface SessionPayload {
  role: UserRole;
  u: string;
  name: string;
  exp: number;
}

export interface ActorContext {
  role: UserRole;
  actorId: string;
  actorName: string;
  label: string;
}

export interface AuthenticatedRequest extends express.Request {
  authSession?: SessionPayload;
  actor?: ActorContext;
}

const failedAttempts = new Map<string, { count: number; resetAt: number }>();

export function getAdminCredentials(): {
  configured: boolean;
  username: string;
  password: string;
} {
  const username = (process.env.ADMIN_USERNAME || '').trim();
  const password = process.env.ADMIN_PASSWORD || '';
  return {
    configured: username.length > 0 && password.length > 0,
    username,
    password,
  };
}

function getSigningKey(): Buffer {
  const envSecret = (process.env.SESSION_SECRET || '').trim();
  if (envSecret) {
    return crypto.createHash('sha256').update(envSecret).digest();
  }
  const { configured, username, password } = getAdminCredentials();
  if (configured) {
    const pk = (process.env.GOOGLE_PRIVATE_KEY || '').trim();
    return crypto
      .createHash('sha256')
      .update(`ouz-admin-session-v1:${username}:${password}:${pk}`)
      .digest();
  }
  return ephemeralSecret;
}

function sha256Buffer(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

export function hashPin(pin: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pin, salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPinHash(pin: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(pin, salt, 32);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function verifyAdminCredentials(submittedUser: string, submittedPass: string): boolean {
  const creds = getAdminCredentials();
  if (!creds.configured) return false;
  if (!submittedUser || !submittedPass) return false;

  const userOk = crypto.timingSafeEqual(
    sha256Buffer(submittedUser.trim()),
    sha256Buffer(creds.username)
  );
  const passOk = crypto.timingSafeEqual(
    sha256Buffer(submittedPass),
    sha256Buffer(creds.password)
  );

  return userOk && passOk;
}

export function buildActorContext(session: SessionPayload): ActorContext {
  if (session.role === 'staff') {
    const cleanName = session.name || session.u;
    return {
      role: 'staff',
      actorId: session.u,
      actorName: cleanName,
      label: `Staff · ${session.u} (${cleanName})`,
    };
  }
  return {
    role: 'admin',
    actorId: session.u,
    actorName: session.name || 'Admin',
    label: `Admin (${session.u})`,
  };
}

export function createSessionToken(params: {
  role: UserRole;
  u: string;
  name: string;
}): string {
  const payload: SessionPayload = {
    role: params.role,
    u: params.u,
    name: params.name,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSigningKey()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | undefined): SessionPayload | null {
  if (!token) return null;

  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;

  const encoded = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSigningKey())
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as Partial<SessionPayload>;
    if (!parsed || typeof parsed.u !== 'string' || typeof parsed.exp !== 'number') {
      return null;
    }
    if (parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }

    const role: UserRole = parsed.role === 'staff' ? 'staff' : 'admin';
    if (role === 'admin') {
      const creds = getAdminCredentials();
      if (!creds.configured) return null;
      const sameAdmin = crypto.timingSafeEqual(
        sha256Buffer(parsed.u),
        sha256Buffer(creds.username)
      );
      if (!sameAdmin) return null;
      return {
        role: 'admin',
        u: creds.username,
        name: typeof parsed.name === 'string' && parsed.name ? parsed.name : 'Admin',
        exp: parsed.exp,
      };
    }

    if (!parsed.u.trim()) return null;
    return {
      role: 'staff',
      u: parsed.u.trim(),
      name: typeof parsed.name === 'string' && parsed.name ? parsed.name : parsed.u.trim(),
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

function isHttpsRequest(req: express.Request): boolean {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return req.secure || proto === 'https';
}

export function setSessionCookie(req: express.Request, res: express.Response, token: string): void {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${SESSION_TTL_SECONDS}`,
    'HttpOnly',
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: express.Request, res: express.Response): void {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function getClientIp(req: express.Request): string {
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return forwarded || req.socket.remoteAddress || 'unknown';
}

export function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const entry = failedAttempts.get(ip);
  if (!entry) return false;
  if (now > entry.resetAt) {
    failedAttempts.delete(ip);
    return false;
  }
  return entry.count >= 10;
}

export function recordFailedLogin(ip: string): void {
  const now = Date.now();
  const entry = failedAttempts.get(ip);
  if (!entry || now > entry.resetAt) {
    failedAttempts.set(ip, { count: 1, resetAt: now + 5 * 60 * 1000 });
  } else {
    entry.count += 1;
  }
}

export function clearFailedLogins(ip: string): void {
  failedAttempts.delete(ip);
}

function verifyCsrfHeaderOrOrigin(req: express.Request): boolean {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    return true;
  }
  if (req.headers['x-requested-with'] === 'XMLHttpRequest') {
    return true;
  }
  const origin = req.headers.origin;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      return originHost === host;
    } catch {
      return false;
    }
  }
  return false;
}

export function requireAuth(
  req: AuthenticatedRequest,
  res: express.Response,
  next: express.NextFunction
): void {
  if (!verifyCsrfHeaderOrOrigin(req)) {
    res.status(403).json({ error: 'Forbidden: missing required request verification.' });
    return;
  }

  const cookies = parseCookies(req.headers.cookie);
  const session = verifySessionToken(cookies[SESSION_COOKIE_NAME]);
  if (!session) {
    res.status(401).json({ error: 'Authentication required. Please log in.' });
    return;
  }

  req.authSession = session;
  req.actor = buildActorContext(session);
  next();
}

export function requireAdminOnly(
  req: AuthenticatedRequest,
  res: express.Response,
  next: express.NextFunction
): void {
  requireAuth(req, res, () => {
    if (req.authSession?.role !== 'admin') {
      res.status(403).json({ error: 'Admin access required for this action.' });
      return;
    }
    next();
  });
}

export const requireAdminAuth = requireAdminOnly;
