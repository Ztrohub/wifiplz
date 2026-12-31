// Public extras: test APK download, Google photos and the ad settings the app reads.
import { Router } from 'express';
import { fileURLToPath } from 'node:url';
import { wrap, safeEqual, httpError } from '../http.js';
import { requireAdmin } from '../services/profiles.js';
import { pool } from '../db.js';

const router = Router();

// Test download of the latest debug APK. Only works when APK_DOWNLOAD_TOKEN is set in server/.env and
// the link carries that exact token. Remove the token to switch it off.
const APK_FILE = fileURLToPath(new URL('../../../builds/WifiPlz-debug.apk', import.meta.url));
router.get('/dl/:token', (req, res) => {
  const token = process.env.APK_DOWNLOAD_TOKEN;
  if (!token || !safeEqual(req.params.token, token)) return res.status(404).end();
  res.download(APK_FILE, 'WifiPlz-debug.apk');
});

// Google profile photos, served from this API so the share card can draw them (a canvas needs CORS).
// Only https links on googleusercontent.com are fetched.
router.get(
  '/avatar',
  wrap(async (req, res) => {
    let target;
    try {
      target = new URL(String(req.query.u || ''));
    } catch {
      throw httpError(400, 'Bad photo address.');
    }
    if (target.protocol !== 'https:' || !/(^|\.)googleusercontent\.com$/.test(target.hostname)) {
      throw httpError(400, 'Not a Google photo.');
    }
    // Redirects are not followed: a redirect could lead the server to any other address.
    let upstream;
    try {
      upstream = await fetch(target, { redirect: 'manual', signal: AbortSignal.timeout(5000) });
    } catch {
      throw httpError(404, 'Photo not found.');
    }
    const type = upstream.headers.get('content-type') || '';
    if (!upstream.ok || !type.startsWith('image/')) throw httpError(404, 'Photo not found.');
    const declared = Number(upstream.headers.get('content-length') || 0);
    if (declared > 512 * 1024) throw httpError(413, 'Photo is too large.');
    const bytes = Buffer.from(await upstream.arrayBuffer());
    if (bytes.length > 512 * 1024) throw httpError(413, 'Photo is too large.');
    res.set('Content-Type', type);
    res.set('Cache-Control', 'public, max-age=86400');
    res.send(bytes);
  })
);

// Which ad types the Android app may show. Read by the app on start; changed by admins without a new APK.
const AD_DEFAULTS = { native: false, interstitial: true };
async function adSettings() {
  const { rows } = await pool.query("SELECT value FROM app_settings WHERE key = 'ads'");
  return { ...AD_DEFAULTS, ...(rows[0]?.value || {}) };
}

router.get(
  '/ads/config',
  wrap(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(await adSettings());
  })
);

router.put(
  '/admin/ads',
  requireAdmin,
  wrap(async (req, res) => {
    const { native, interstitial } = req.body || {};
    if (typeof native !== 'boolean' || typeof interstitial !== 'boolean') {
      throw httpError(400, 'Set native and interstitial to true or false.');
    }
    await pool.query(
      `INSERT INTO app_settings (key, value) VALUES ('ads', $1)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [JSON.stringify({ native, interstitial })]
    );
    res.json({ ok: true, native, interstitial });
  })
);

export default router;
