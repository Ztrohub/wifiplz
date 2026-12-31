// Shared request helpers: errors, login checks, ids and cache headers.
import { timingSafeEqual } from 'node:crypto';
import jwt from 'jsonwebtoken';

export const publicCache = (value) => (_req, res, next) => {
  res.set('Cache-Control', value);
  next();
};
export const CACHE_GEO = 'public, max-age=0, s-maxage=86400, stale-while-revalidate=86400';
export const CACHE_LIST = 'public, max-age=0, s-maxage=60, stale-while-revalidate=300';
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const DEVICE_RE = /^[\w-]{8,80}$/;

export const jwtSecret = () => process.env.JWT_SECRET || process.env.APP_SECRET || 'dev-only-jwt-secret';
export const issueToken = (userId) => jwt.sign({ sub: userId }, jwtSecret(), { expiresIn: '365d' });

export const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// Constant-time string comparison, so a secret cannot be guessed letter by letter from response timing.
export function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && timingSafeEqual(left, right);
}

export function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  err.expose = true;
  return err;
}

// Attaches req.userId from the "Authorization: Bearer <token>" header.
export function auth(required = true) {
  return (req, res, next) => {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) {
      if (required) return res.status(401).json({ error: 'Please sign in first.' });
      return next();
    }
    try {
      req.userId = jwt.verify(token, jwtSecret()).sub;
      next();
    } catch {
      res.status(401).json({ error: 'Your session expired. Reload the page to continue.' });
    }
  };
}

// Like auth(), but never fails: used by public pages that show extra info to signed-in users.
export function optionalUser(req, _res, next) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    try {
      req.userId = jwt.verify(header.slice(7), jwtSecret()).sub;
    } catch {
      /* invalid or expired token: treat as anonymous */
    }
  }
  next();
}

export function deviceIdFrom(req) {
  const id = String(req.headers['x-device-id'] || '');
  if (!DEVICE_RE.test(id)) throw httpError(400, 'Missing device id.');
  return id;
}
