import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { initDb } from './db.js';
import api from './routes.js';

const app = express();
const port = Number(process.env.PORT) || 4000;

// CLIENT_ORIGIN can list several origins, separated by commas. The Capacitor app (Android APK, iOS)
// loads its screens from https://localhost or capacitor://localhost, so those are always allowed.
const configuredOrigins = (process.env.CLIENT_ORIGIN || '').split(',').map((o) => o.trim()).filter(Boolean);
const allowedOrigins = configuredOrigins.length
  ? [...configuredOrigins, 'https://localhost', 'capacitor://localhost', 'http://localhost']
  : true;
app.use(cors({ origin: allowedOrigins }));
app.use(express.json({ limit: '100kb' }));
app.use('/api', api);

// If a production build exists (client/dist), serve the app from the same origin.
// Used for sharing over a tunnel: one port serves both the pages and the API.
const clientDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');
if (fs.existsSync(path.join(clientDist, 'index.html'))) {
  app.use(express.static(clientDist, { index: 'index.html', maxAge: 0 }));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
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
