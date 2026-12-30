import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import compression from 'compression';
import helmet from 'helmet';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { initDb } from './db.js';
import api from './routes.js';
import { rateLimit } from './rateLimit.js';

const app = express();
const port = Number(process.env.PORT) || 4000;
const isProduction = process.env.NODE_ENV === 'production';

// In production the signing secret must be set. The fallback in routes.js is for local development only.
if (isProduction && !(process.env.JWT_SECRET || process.env.APP_SECRET)) {
  console.error('JWT_SECRET is not set. Refusing to start in production.');
  process.exit(1);
}

// Behind the Cloudflare tunnel (or any reverse proxy) the client address is in X-Forwarded-For.
// One trusted hop lets rate limits and Turnstile see the real visitor address.
// Number of reverse proxies in front of the API. 1 = Nginx Proxy Manager only; 2 = Cloudflare proxy plus Nginx Proxy Manager.
app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);
app.disable('x-powered-by');

// Security headers. The CSP is off for now: Google sign-in and Turnstile load their own scripts.
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);
app.use(compression());

// CLIENT_ORIGIN can list several origins, separated by commas. The Capacitor app (Android APK, iOS)
// loads its screens from https://localhost or capacitor://localhost, so those are always allowed.
const configuredOrigins = (process.env.CLIENT_ORIGIN || '').split(',').map((o) => o.trim()).filter(Boolean);
const allowedOrigins = configuredOrigins.length
  ? [...configuredOrigins, 'https://localhost', 'capacitor://localhost', 'http://localhost']
  : true;
app.use(cors({ origin: allowedOrigins }));
app.use(express.json({ limit: '100kb' }));

// Request limits per IP. The generous limit covers normal use; the auth limit slows down account creation abuse.
app.use('/api/auth', rateLimit({ windowMs: 60_000, max: 30 }));
app.use('/api', rateLimit({ windowMs: 60_000, max: 300 }));
app.use('/api', api);

// Health check. Returns only the status, never versions, settings, database details or errors.
// It is also the root page of the API domain on the server-only deployment (no web app there).
const healthy = (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ status: 'ok' });
};
app.get('/api/health', healthy);

// If a production build exists (client/dist), serve the app from the same origin.
// Used for sharing over a tunnel: one port serves both the pages and the API.
// Hashed files under /assets never change, so browsers and CDNs may keep them for a year.
// index.html is always revalidated so a new build is picked up at once.
const clientDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');
if (!fs.existsSync(path.join(clientDist, 'index.html'))) {
  app.get('/', healthy);
}
if (fs.existsSync(path.join(clientDist, 'index.html'))) {
  app.use(
    express.static(clientDist, {
      index: false,
      setHeaders(res, filePath) {
        if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.set('Cache-Control', 'public, max-age=31536000, immutable');
        } else {
          res.set('Cache-Control', 'no-cache');
        }
      },
    })
  );
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
    res.set('Cache-Control', 'no-cache');
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

app.use((err, _req, res, _next) => {
  if (!err.expose) console.error(err);
  res.status(err.status || 500).json({ error: err.expose ? err.message : 'Something went wrong. Please try again.' });
});

initDb()
  .then(() => {
    app.listen(port, () => console.log(`WifiPlz API running on http://localhost:${port}`));
  })
  .catch((err) => {
    console.error('Could not connect to PostgreSQL. Check DATABASE_URL in server/.env', err.message);
    process.exit(1);
  });
