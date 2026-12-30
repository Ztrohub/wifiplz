import { Router } from 'express';
import { fileURLToPath } from 'node:url';
import { timingSafeEqual } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { OAuth2Client } from 'google-auth-library';
import { pool } from './db.js';
import {
  ACHIEVEMENTS,
  dedupeKey,
  decryptPassword,
  encryptPassword,
  expFromStats,
  levelProgress,
  normalizeName,
  randomGuestName,
  similarity,
  statsFor,
  recheckAchievements,
  unlockAchievements,
  wilsonLowerBound,
} from './lib.js';

const router = Router();

// Cache rules for CDNs and browsers. By default every API response is private: it can depend on the signed-in
// user, the device (votes, bookmarks) or a takedown, so no shared cache may store it.
// Only the public lists below opt in, and they never include per-user fields or device data.
router.use((_req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});
const publicCache = (value) => (_req, res, next) => {
  res.set('Cache-Control', value);
  next();
};
const CACHE_GEO = 'public, max-age=0, s-maxage=86400, stale-while-revalidate=86400';
const CACHE_LIST = 'public, max-age=0, s-maxage=60, stale-while-revalidate=300';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEVICE_RE = /^[\w-]{8,80}$/;

const jwtSecret = () => process.env.JWT_SECRET || process.env.APP_SECRET || 'dev-only-jwt-secret';
const issueToken = (userId) => jwt.sign({ sub: userId }, jwtSecret(), { expiresIn: '365d' });

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// SQL test: the user id in `col` is not banned. Votes, bookmarks, address suggestions and reports of banned
// users count for nobody else. Their own view is handled where a viewer id is available.
const notBanned = (col) => `NOT EXISTS (SELECT 1 FROM users nb WHERE nb.id = ${col} AND nb.banned_at IS NOT NULL)`;

// Ban a user (a ban cannot be lifted). Effects:
//  - the duplicate-check key of the user's passwords is cleared, so their hidden posts cannot block others;
//  - the authors of posts the banned user voted on lose the votes' effect, so their achievements are re-checked.
async function banUser(userId) {
  await pool.query('UPDATE users SET banned_at = COALESCE(banned_at, now()) WHERE id = $1', [userId]);
  await pool.query('UPDATE posts SET dedupe_key = NULL WHERE user_id = $1', [userId]);
  const { rows } = await pool.query(
    'SELECT DISTINCT p.user_id FROM votes v JOIN posts p ON p.id = v.post_id WHERE v.user_id = $1 AND p.user_id <> $1',
    [userId]
  );
  for (const r of rows) await recheckAchievements(r.user_id);
}

// Test download of the latest debug APK. Only works when APK_DOWNLOAD_TOKEN is set in server/.env and
// the link carries that exact token. Remove the token to switch it off.
const APK_FILE = fileURLToPath(new URL('../../builds/WifiPlz-debug.apk', import.meta.url));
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

// Constant-time string comparison, so a secret cannot be guessed letter by letter from response timing.
function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && timingSafeEqual(left, right);
}

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  err.expose = true;
  return err;
}

// Attaches req.userId from the "Authorization: Bearer <token>" header.
function auth(required = true) {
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
function optionalUser(req, _res, next) {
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

// Adds `bookmarked` to each post for the signed-in user.
async function markBookmarks(posts, userId) {
  if (!posts.length) return posts;
  let saved = new Set();
  if (userId) {
    const { rows } = await pool.query(
      'SELECT post_id FROM bookmarks WHERE user_id = $1 AND post_id = ANY($2::uuid[])',
      [userId, posts.map((p) => p.id)]
    );
    saved = new Set(rows.map((r) => r.post_id));
  }
  return posts.map((p) => ({ ...p, bookmarked: saved.has(p.id) }));
}

function deviceIdFrom(req) {
  const id = String(req.headers['x-device-id'] || '');
  if (!DEVICE_RE.test(id)) throw httpError(400, 'Missing device id.');
  return id;
}

// ---------- Profiles ----------
async function buildProfile(userId) {
  const { rows } = await pool.query(
    `SELECT id, display_name, auth_type, avatar_url, created_at, tour_done, email,
            country_id, state_id, city_id, ${REGION_NAMES('users')}
     FROM users WHERE id = $1`,
    [userId]
  );
  const u = rows[0];
  if (!u) return null;
  const s = (await statsFor([userId])).get(userId);
  const exp = expFromStats(s, s.achievements);
  const lp = levelProgress(exp);
  return {
    user: {
      id: u.id,
      displayName: u.display_name,
      authType: u.auth_type,
      avatarUrl: u.avatar_url,
      createdAt: u.created_at,
      tourDone: u.tour_done,
      region: { countryId: u.country_id, stateId: u.state_id, cityId: u.city_id, country: u.country, state: u.state, city: u.city },
      regionSet: !!u.country_id,
      isAdmin: u.auth_type === 'google' && !!u.email && adminEmails().includes(u.email.toLowerCase()),
    },
    stats: { posts: s.posts, votes: s.votes, useful: s.useful },
    exp,
    level: lp.level,
    progress: { current: lp.current, needed: lp.needed, pct: lp.pct },
    achievements: ACHIEVEMENTS.map((a) => ({
      code: a.code,
      name: a.name,
      icon: a.icon,
      desc: a.desc,
      exp: a.exp,
      unlocked: s.achievements.includes(a.code),
    })),
  };
}

async function levelsFor(userIds) {
  const stats = await statsFor([...new Set(userIds)]);
  const levels = new Map();
  for (const [id, s] of stats) levels.set(id, levelProgress(expFromStats(s, s.achievements)).level);
  return levels;
}

// Posts from banned users are hidden from everyone except their author. Votes they cast do not count.
const REPORT_REASONS = ['Offensive or harmful', 'Spam or fake', 'Place should not be shared', 'Other'];

// Rate limit for sharing: at most POST_LIMIT_PER_HOUR new passwords per account per hour (kept in memory).
const POST_LIMIT_PER_HOUR = Number(process.env.POST_LIMIT_PER_HOUR) || 10;
const postTimes = new Map();
function checkPostRate(userId) {
  const now = Date.now();
  const recent = (postTimes.get(userId) || []).filter((t) => now - t < 3600000);
  if (recent.length >= POST_LIMIT_PER_HOUR) {
    throw httpError(429, 'You shared many passwords in a short time. Please wait a while before sharing again.');
  }
  recent.push(now);
  postTimes.set(userId, recent);
}

// Cloudflare Turnstile (anti-bot check). Skipped when TURNSTILE_SECRET_KEY is not set, for local development.
async function verifyTurnstile(req) {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) return;
  const token = String(req.body?.turnstileToken || '');
  if (!token) throw httpError(400, 'Please complete the security check.');
  const form = new URLSearchParams({ secret, response: token });
  if (req.ip) form.set('remoteip', req.ip);
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(8000),
  });
  const data = await res.json().catch(() => ({}));
  if (!data.success) throw httpError(400, 'The security check failed. Please try again.');
}

// ---------- Posts ----------
// Shared query for every list of posts. `where` is trusted SQL, values go in `params`.
async function queryPosts(where, params, deviceId, viewerId = null) {
  const deviceParam = `$${params.length + 1}`;
  const viewerParam = `$${params.length + 2}`;
  const { rows } = await pool.query(
    `SELECT p.id, p.ssid, p.password_enc, p.username_enc, p.address, p.created_at, p.user_id,
            l.id AS location_id, l.name AS location_name, ${TOP_ADDRESS('l')} AS location_address,
            u.display_name, u.auth_type, u.avatar_url,
            COALESCE(SUM(POWER(0.5, EXTRACT(EPOCH FROM (now() - v.created_at)) / 86400.0 / 14)) FILTER (WHERE v.value = 1), 0)::float8 AS up_w,
            COALESCE(SUM(POWER(0.5, EXTRACT(EPOCH FROM (now() - v.created_at)) / 86400.0 / 14)) FILTER (WHERE v.value = -1), 0)::float8 AS dn_w,
            COUNT(v.id) FILTER (WHERE v.value = 1)::int AS up_n,
            COUNT(v.id) FILTER (WHERE v.value = -1)::int AS down_n,
            (SELECT mv.value FROM votes mv WHERE mv.post_id = p.id AND mv.device_id = ${deviceParam}) AS my_vote,
            (SELECT COUNT(*) FROM bookmarks bk WHERE bk.post_id = p.id AND ${notBanned('bk.user_id')})::int AS bookmark_count
     FROM posts p
     JOIN locations l ON l.id = p.location_id
     JOIN users u ON u.id = p.user_id
     LEFT JOIN votes v ON v.post_id = p.id
       AND (${notBanned('v.user_id')} OR v.user_id = ${viewerParam})
     WHERE (${where}) AND l.taken_down_at IS NULL AND (u.banned_at IS NULL OR p.user_id = ${viewerParam})
       AND NOT EXISTS (SELECT 1 FROM user_blocks ub WHERE ub.blocker_id = ${viewerParam} AND ub.blocked_id = p.user_id)
     GROUP BY p.id, l.id, u.id
     ORDER BY p.created_at DESC`,
    [...params, deviceId || '', viewerId]
  );
  const levels = await levelsFor(rows.map((r) => r.user_id));
  return rows.map((r) => {
    const weight = r.up_w + r.dn_w;
    return {
      id: r.id,
      ssid: r.ssid,
      password: decryptPassword(r.password_enc),
      // The login username is shown only with the password (the client hides both until the ad is watched).
      usesUsername: !!r.username_enc,
      username: r.username_enc ? decryptPassword(r.username_enc) : null,
      address: r.address,
      createdAt: r.created_at,
      location: { id: r.location_id, name: r.location_name, address: r.location_address },
      author: {
        id: r.user_id,
        displayName: r.display_name,
        authType: r.auth_type,
        avatarUrl: r.avatar_url,
        level: levels.get(r.user_id) || 1,
      },
      up: r.up_n,
      down: r.down_n,
      total: r.up_n + r.down_n,
      confidence: weight > 0 ? r.up_w / weight : null,
      // How many people have bookmarked this password (the count only, never who).
      bookmarks: r.bookmark_count,
      score: wilsonLowerBound(r.up_w, weight),
      myVote: r.my_vote,
    };
  });
}

// "rating" sort: Wilson score (time-decayed), then raw thumbs up, then total voters.
// "bookmarks" sort: most bookmarks first, ties go to the "rating" order.
function sortPosts(posts, sort) {
  const byRating = (a, b) => b.score - a.score || b.up - a.up || b.total - a.total || new Date(b.createdAt) - new Date(a.createdAt);
  if (sort === 'bookmarks') {
    return [...posts].sort((a, b) => b.bookmarks - a.bookmarks || byRating(a, b));
  }
  if (sort === 'rating') {
    return [...posts].sort(byRating);
  }
  return posts;
}

// ---------- Auth ----------
router.post(
  '/auth/guest',
  wrap(async (req, res) => {
    const deviceId = String(req.body?.deviceId || '');
    if (!DEVICE_RE.test(deviceId)) throw httpError(400, 'Invalid device id.');

    let { rows } = await pool.query("SELECT id FROM users WHERE device_id = $1 AND auth_type = 'guest'", [deviceId]);
    let userId = rows[0]?.id;
    if (!userId) {
      const ins = await pool.query(
        `INSERT INTO users (auth_type, display_name, device_id) VALUES ('guest', $1, $2)
         ON CONFLICT (device_id) DO NOTHING RETURNING id`,
        [randomGuestName(), deviceId]
      );
      userId = ins.rows[0]?.id;
      if (!userId) {
        userId = (await pool.query("SELECT id FROM users WHERE device_id = $1 AND auth_type = 'guest'", [deviceId])).rows[0].id;
      }
    }
    res.json({ token: issueToken(userId), ...(await buildProfile(userId)) });
  })
);

// ---------- Admin ----------
// Admins are Google accounts with a verified email listed in ADMIN_EMAILS (comma-separated).
const adminEmails = () => (process.env.ADMIN_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);

async function isAdminUser(userId) {
  if (!userId) return false;
  const { rows } = await pool.query('SELECT email, auth_type FROM users WHERE id = $1', [userId]);
  const u = rows[0];
  return !!u && u.auth_type === 'google' && !!u.email && adminEmails().includes(u.email.toLowerCase());
}

// Requires a signed-in admin.
const requireAdmin = [
  auth(true),
  wrap(async (req, _res, next) => {
    if (!(await isAdminUser(req.userId))) throw httpError(403, 'Admins only.');
    next();
  }),
];

const googleClient = () => {
  if (!process.env.GOOGLE_CLIENT_ID) throw httpError(503, 'Google sign-in is not configured on this server yet.');
  return new OAuth2Client(process.env.GOOGLE_CLIENT_ID);
};

router.post(
  '/auth/google',
  auth(false),
  wrap(async (req, res) => {
    const client = googleClient();
    const credential = String(req.body?.credential || '');
    let payload;
    try {
      const ticket = await client.verifyIdToken({ idToken: credential, audience: process.env.GOOGLE_CLIENT_ID });
      payload = ticket.getPayload();
    } catch {
      throw httpError(401, 'Google sign-in failed. Please try again.');
    }
    const { sub, name, picture } = payload;
    const email = payload.email_verified ? String(payload.email || '').toLowerCase() : null;
    const displayName = (name || 'Google user').slice(0, 24);

    const existing = (await pool.query('SELECT * FROM users WHERE google_sub = $1', [sub])).rows[0];
    let userId;

    if (existing) {
      userId = existing.id;
      // Keep the guest history: move posts, votes and achievements from the current guest into this account.
      if (req.userId && req.userId !== existing.id) {
        const guest = (await pool.query("SELECT * FROM users WHERE id = $1 AND auth_type = 'guest'", [req.userId])).rows[0];
        if (guest) {
          const tx = await pool.connect();
          try {
            await tx.query('BEGIN');
            await tx.query('UPDATE posts SET user_id = $2 WHERE user_id = $1', [guest.id, existing.id]);
            await tx.query('UPDATE votes SET user_id = $2 WHERE user_id = $1', [guest.id, existing.id]);
            // Bookmarks are private per account: copy them over before the guest row (and its bookmarks) is deleted.
            await tx.query(
              `INSERT INTO bookmarks (user_id, post_id, created_at)
               SELECT $2, post_id, created_at FROM bookmarks WHERE user_id = $1
               ON CONFLICT DO NOTHING`,
              [guest.id, existing.id]
            );
            await tx.query(
              `INSERT INTO user_achievements (user_id, code, unlocked_at)
               SELECT $2, code, unlocked_at FROM user_achievements WHERE user_id = $1
               ON CONFLICT DO NOTHING`,
              [guest.id, existing.id]
            );
            await tx.query('DELETE FROM users WHERE id = $1', [guest.id]);
            await tx.query('COMMIT');
          } catch (err) {
            await tx.query('ROLLBACK');
            throw err;
          } finally {
            tx.release();
          }
        }
      }
    } else {
      const guest = req.userId
        ? (await pool.query("SELECT id FROM users WHERE id = $1 AND auth_type = 'guest'", [req.userId])).rows[0]
        : null;
      if (guest) {
        // Upgrade the guest account in place: history stays, name becomes the Google name.
        await pool.query(
          `UPDATE users SET auth_type = 'google', google_sub = $2, display_name = $3, avatar_url = $4, device_id = NULL WHERE id = $1`,
          [guest.id, sub, displayName, picture || null]
        );
        userId = guest.id;
      } else {
        const ins = await pool.query(
          `INSERT INTO users (auth_type, google_sub, display_name, avatar_url) VALUES ('google', $1, $2, $3) RETURNING id`,
          [sub, displayName, picture || null]
        );
        userId = ins.rows[0].id;
      }
    }

    if (email) await pool.query('UPDATE users SET email = $2 WHERE id = $1', [userId, email]);
    const newAchievements = await unlockAchievements(userId);
    res.json({ token: issueToken(userId), newAchievements, ...(await buildProfile(userId)) });
  })
);

// ---------- Me ----------
router.get(
  '/me',
  auth(true),
  wrap(async (req, res) => {
    const profile = await buildProfile(req.userId);
    if (!profile) throw httpError(404, 'Account not found. Reload the page.');
    res.json(profile);
  })
);

router.patch(
  '/me',
  auth(true),
  wrap(async (req, res) => {
    const me = (await pool.query('SELECT auth_type FROM users WHERE id = $1', [req.userId])).rows[0];
    if (!me) throw httpError(404, 'Account not found.');
    if (me.auth_type !== 'google') {
      throw httpError(403, 'Guest names are random. Sign in with Google to change your name.');
    }
    const name = String(req.body?.displayName || '').trim().replace(/\s+/g, ' ');
    if (name.length < 2 || name.length > 24) throw httpError(400, 'Name must be 2 to 24 characters.');
    await pool.query('UPDATE users SET display_name = $2 WHERE id = $1', [req.userId, name]);
    res.json(await buildProfile(req.userId));
  })
);

router.get(
  '/me/posts',
  auth(true),
  wrap(async (req, res) => {
    const posts = await queryPosts('p.user_id = $1', [req.userId], req.headers['x-device-id'], req.userId);
    res.json({ posts });
  })
);

// ---------- Regions (country / state / city) ----------

// Checks a { countryId, stateId, cityId } choice against the reference data. Each level must belong to the one above.
async function resolveRegion(input) {
  const none = { countryId: null, stateId: null, cityId: null };
  if (!input || !input.countryId) return none;
  const countryId = Number(input.countryId);
  const stateId = input.stateId ? Number(input.stateId) : null;
  const cityId = input.cityId ? Number(input.cityId) : null;
  if (!Number.isInteger(countryId) || countryId <= 0) throw httpError(400, 'Choose a valid country.');
  if (!(await pool.query('SELECT 1 FROM geo_countries WHERE id = $1', [countryId])).rowCount) throw httpError(400, 'Choose a valid country.');
  if (stateId !== null) {
    if (!Number.isInteger(stateId) || !(await pool.query('SELECT 1 FROM geo_states WHERE id = $1 AND country_id = $2', [stateId, countryId])).rowCount) {
      throw httpError(400, 'Choose a valid state or province.');
    }
  }
  if (cityId !== null) {
    if (stateId === null) throw httpError(400, 'Choose a state or province before a city.');
    if (!Number.isInteger(cityId) || !(await pool.query('SELECT 1 FROM geo_cities WHERE id = $1 AND state_id = $2', [cityId, stateId])).rowCount) {
      throw httpError(400, 'Choose a valid city.');
    }
  }
  return { countryId, stateId, cityId };
}

// Names of a location's region, as correlated subqueries (no joins, so grouped queries stay simple).
const REGION_NAMES = (l) => `(SELECT name FROM geo_cities WHERE id = ${l}.city_id) AS city,
  (SELECT name FROM geo_states WHERE id = ${l}.state_id) AS state,
  (SELECT name FROM geo_countries WHERE id = ${l}.country_id) AS country`;

// Optional ?countryId= &stateId= &cityId= filter for location lists. Appends to params.
function regionFilterSql(query, params, alias = 'l') {
  const parts = [];
  const pick = (key, col) => {
    const n = Number(query[key]);
    if (Number.isInteger(n) && n > 0) {
      params.push(n);
      parts.push(`${alias}.${col} = $${params.length}`);
    }
  };
  pick('countryId', 'country_id');
  pick('stateId', 'state_id');
  pick('cityId', 'city_id');
  return parts.length ? ` AND ${parts.join(' AND ')}` : '';
}

router.get(
  '/geo/countries',
  publicCache(CACHE_GEO),
  wrap(async (_req, res) => {
    const { rows } = await pool.query('SELECT id, name, iso2 FROM geo_countries ORDER BY name');
    res.json({ countries: rows });
  })
);

router.get(
  '/geo/countries/:id/states',
  publicCache(CACHE_GEO),
  wrap(async (req, res) => {
    const { rows } = await pool.query('SELECT id, name FROM geo_states WHERE country_id = $1 ORDER BY name', [Number(req.params.id) || 0]);
    res.json({ states: rows });
  })
);

router.get(
  '/geo/states/:id/cities',
  publicCache(CACHE_GEO),
  wrap(async (req, res) => {
    const { rows } = await pool.query('SELECT id, name FROM geo_cities WHERE state_id = $1 ORDER BY name', [Number(req.params.id) || 0]);
    res.json({ cities: rows });
  })
);

// Nearest city to a GPS point (used by the Android app's "use my location" button).
// The coordinates are used for this one lookup only: they are not stored and not logged.
let cityList = null;
async function loadCityList() {
  if (!cityList) {
    const { readFile } = await import('fs/promises');
    const json = JSON.parse(await readFile(new URL('./data/city-coords.json', import.meta.url), 'utf8'));
    cityList = Object.entries(json).map(([id, [lat, lng]]) => ({ id: Number(id), lat, lng }));
  }
  return cityList;
}

function distanceKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLng = (lng2 - lng1) * toRad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

router.get(
  '/geo/nearest',
  wrap(async (req, res) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      return res.status(400).json({ error: 'Invalid location.' });
    }
    const cities = await loadCityList();
    let best = null;
    let bestKm = Infinity;
    for (const c of cities) {
      const d = distanceKm(lat, lng, c.lat, c.lng);
      if (d < bestKm) {
        bestKm = d;
        best = c;
      }
    }
    if (!best) return res.status(404).json({ error: 'No city found near this location.' });
    const { rows } = await pool.query(
      `SELECT c.id AS "cityId", c.name AS city, s.id AS "stateId", s.name AS state,
              co.id AS "countryId", co.name AS country
       FROM geo_cities c
       JOIN geo_states s ON s.id = c.state_id
       JOIN geo_countries co ON co.id = c.country_id
       WHERE c.id = $1`,
      [best.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'No city found near this location.' });
    res.json({ region: rows[0], distanceKm: Math.round(bestKm) });
  })
);

// The signed-in user's default region (asked on first visit, editable in the profile).
router.put(
  '/me/region',
  auth(true),
  wrap(async (req, res) => {
    const r = await resolveRegion(req.body?.region);
    if (!r.countryId) throw httpError(400, 'Choose at least a country.');
    await pool.query('UPDATE users SET country_id = $2, state_id = $3, city_id = $4 WHERE id = $1', [req.userId, r.countryId, r.stateId, r.cityId]);
    res.json(await buildProfile(req.userId));
  })
);

// ---------- Locations ----------

// Location labels (shown with an icon on lists and the location page):
//  - "new":      the location was added in the last LABEL_RULES.newDays days
//  - "changing": at least LABEL_RULES.changingPosts passwords were shared in the last LABEL_RULES.changingDays days
//  - "stable":   the newest password is at least LABEL_RULES.stableDays days old AND its votes are net positive
// A location gets at most one label; the first matching rule above wins (new > changing > stable).
const LABEL_RULES = { newDays: 7, changingPosts: 3, changingDays: 30, stableDays: 90 };

// Adds a `labels` array to each row that has an `id` (a location).
async function attachLabels(rows) {
  if (!rows.length) return rows;
  const { rows: stats } = await pool.query(
    `SELECT l.id,
            (l.created_at > now() - make_interval(days => $2)) AS is_new,
            (SELECT COUNT(*) FROM posts p WHERE p.location_id = l.id AND ${notBanned('p.user_id')} AND p.created_at > now() - make_interval(days => $3))::int AS recent,
            (SELECT MAX(p.created_at) FROM posts p WHERE p.location_id = l.id AND ${notBanned('p.user_id')}) AS last_post,
            (SELECT COALESCE(SUM(v.value), 0) FROM votes v WHERE v.post_id = (
               SELECT p.id FROM posts p WHERE p.location_id = l.id AND ${notBanned('p.user_id')} ORDER BY p.created_at DESC LIMIT 1)
               AND ${notBanned('v.user_id')})::int AS newest_net
     FROM locations l WHERE l.id = ANY($1::uuid[])`,
    [rows.map((r) => r.id), LABEL_RULES.newDays, LABEL_RULES.changingDays]
  );
  const byId = new Map(stats.map((s) => [s.id, s]));
  const stableBefore = Date.now() - LABEL_RULES.stableDays * 86400000;
  for (const r of rows) {
    const s = byId.get(r.id);
    // One label per location, by priority: new, then changing, then stable.
    let label = null;
    if (s) {
      if (s.is_new) label = 'new';
      else if (s.recent >= LABEL_RULES.changingPosts) label = 'changing';
      // Stable: the newest password is old enough AND its votes are net positive (still working for people).
      else if (s.last_post && new Date(s.last_post).getTime() <= stableBefore && s.newest_net > 0) label = 'stable';
    }
    r.labels = label ? [label] : [];
  }
  return rows;
}

router.get(
  '/locations/popular',
  publicCache(CACHE_LIST),
  wrap(async (req, res) => {
    const params = [];
    const filter = regionFilterSql(req.query, params);
    const { rows } = await pool.query(
      `SELECT l.id, l.name, ${TOP_ADDRESS('l')} AS address, ${REGION_NAMES('l')},
              COUNT(DISTINCT p.id)::int AS posts,
              COUNT(v.id)::int AS votes
       FROM locations l
       JOIN posts p ON p.location_id = l.id
       JOIN users pu ON pu.id = p.user_id AND pu.banned_at IS NULL
       LEFT JOIN votes v ON v.post_id = p.id AND ${notBanned('v.user_id')}
       WHERE l.taken_down_at IS NULL${filter}
       GROUP BY l.id
       ORDER BY posts DESC, votes DESC, l.name
       LIMIT 12`,
      params
    );
    res.json({ locations: await attachLabels(rows) });
  })
);

router.get(
  '/locations/search',
  publicCache(CACHE_LIST),
  wrap(async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 80);
    if (!q) return res.json({ locations: [] });
    const pattern = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const params = [pattern];
    const filter = regionFilterSql(req.query, params);
    const { rows } = await pool.query(
      `SELECT l.id, l.name, ${TOP_ADDRESS('l')} AS address, ${REGION_NAMES('l')},
              (SELECT COUNT(*) FROM posts p JOIN users pu ON pu.id = p.user_id WHERE p.location_id = l.id AND pu.banned_at IS NULL)::int AS posts
       FROM locations l
       WHERE (l.name ILIKE $1 OR ${TOP_ADDRESS('l')} ILIKE $1) AND l.taken_down_at IS NULL${filter} AND ${VISIBLE_POST('l')}
       ORDER BY posts DESC, l.name
       LIMIT 20`,
      params
    );
    res.json({ locations: await attachLabels(rows) });
  })
);

// "Did you mean ...?" suggestions for a location name typed in the post form.
router.get(
  '/locations/similar',
  publicCache(CACHE_LIST),
  wrap(async (req, res) => {
    const name = String(req.query.name || '').trim();
    if (name.length < 2) return res.json({ locations: [] });
    const norm = normalizeName(name);
    // Only suggest places in the region chosen in the form (same filter as /locations/search).
    const params = [];
    const filter = regionFilterSql(req.query, params);
    const { rows } = await pool.query(`SELECT l.id, l.name, ${TOP_ADDRESS('l')} AS address, l.normalized_name FROM locations l WHERE l.taken_down_at IS NULL${filter} AND ${VISIBLE_POST('l')} LIMIT 2000`, params);
    const suggestions = rows
      .filter((r) => r.normalized_name !== norm)
      .map((r) => {
        const contains = r.normalized_name.includes(norm) || norm.includes(r.normalized_name);
        return { id: r.id, name: r.name, address: r.address, score: contains ? Math.max(0.6, similarity(norm, r.normalized_name)) : similarity(norm, r.normalized_name) };
      })
      .filter((r) => r.score >= 0.5)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map(({ id, name: n, address, score }) => ({ id, name: n, address, score: Number(score.toFixed(2)) }));
    res.json({ locations: suggestions });
  })
);

// Address shown for a location = the suggestion with the most agreeing devices (oldest wins a tie).
// The post's author and whether the author is banned (used to refuse actions on hidden posts).
const POST_AUTHOR_SQL = 'SELECT p.user_id, (u.banned_at IS NOT NULL) AS author_banned FROM posts p JOIN users u ON u.id = p.user_id WHERE p.id = $1';

// A location is listed only when someone other than a banned user has shared a password there.
const VISIBLE_POST = (loc) => `EXISTS (SELECT 1 FROM posts vp WHERE vp.location_id = ${loc}.id AND ${notBanned('vp.user_id')})`;

// Suggestions and agreements of banned users are left out.
const TOP_ADDRESS = (loc) => `(SELECT a.address FROM location_addresses a
  LEFT JOIN location_address_votes av ON av.address_id = a.id AND ${notBanned('av.user_id')}
  WHERE a.location_id = ${loc}.id AND ${notBanned('a.user_id')}
  GROUP BY a.id, a.address, a.created_at
  ORDER BY COUNT(av.address_id) DESC, a.created_at ASC LIMIT 1)`;

// A banned user still sees their own suggestions (viewerId), so their client looks normal; nobody else does.
async function listAddresses(locationId, deviceId, viewerId = null) {
  const { rows } = await pool.query(
    `SELECT a.id, a.address, a.country_id, a.state_id, a.city_id, ${REGION_NAMES('a')},
            COUNT(v.address_id)::int AS votes,
            COALESCE(BOOL_OR(v.device_id = $2), false) AS mine
     FROM location_addresses a
     LEFT JOIN location_address_votes v ON v.address_id = a.id AND (${notBanned('v.user_id')} OR v.user_id = $3)
     WHERE a.location_id = $1 AND (${notBanned('a.user_id')} OR a.user_id = $3)
     GROUP BY a.id, a.address, a.created_at
     ORDER BY votes DESC, a.created_at ASC`,
    [locationId, deviceId || '', viewerId]
  );
  return rows.map((r) => ({
    id: r.id,
    address: r.address,
    votes: r.votes,
    mine: r.mine,
    region: { countryId: r.country_id, stateId: r.state_id, cityId: r.city_id, country: r.country, state: r.state, city: r.city },
  }));
}

// Adds a suggested address. Returns false when the same address (ignoring case/spacing) already exists.
// Each user may suggest one address per location. The suggester's device automatically agrees with it,
// moving any earlier agreement that device had at this location.
// Returns 'added' | 'duplicate' | 'limit'.
// A suggestion is an address plus a region (region may be empty). Same address with another region is a different suggestion.
async function addAddressSuggestion(locationId, address, userId, deviceId, region = null) {
  const already = await pool.query(
    'SELECT 1 FROM location_addresses WHERE location_id = $1 AND user_id = $2 LIMIT 1',
    [locationId, userId]
  );
  if (already.rowCount) return 'limit';
  const regionIds = [region?.countryId || null, region?.stateId || null, region?.cityId || null];
  let row = (
    await pool.query(
      `INSERT INTO location_addresses (location_id, address, normalized, user_id, country_id, state_id, city_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING RETURNING id`,
      [locationId, address, normalizeName(address), userId, ...regionIds]
    )
  ).rows[0];
  if (!row) {
    // The same suggestion may have been made by a banned user. It must not block this one, so it is taken over.
    const hidden = (
      await pool.query(
        `SELECT a.id FROM location_addresses a
         WHERE a.location_id = $1 AND a.normalized = $2
           AND COALESCE(a.country_id, 0) = COALESCE($3::int, 0) AND COALESCE(a.state_id, 0) = COALESCE($4::int, 0)
           AND COALESCE(a.city_id, 0) = COALESCE($5::int, 0)
           AND EXISTS (SELECT 1 FROM users nb WHERE nb.id = a.user_id AND nb.banned_at IS NOT NULL)`,
        [locationId, normalizeName(address), ...regionIds]
      )
    ).rows[0];
    if (!hidden) return 'duplicate';
    await pool.query('UPDATE location_addresses SET user_id = $2 WHERE id = $1', [hidden.id, userId]);
    row = hidden;
  }
  await pool.query(
    `DELETE FROM location_address_votes v USING location_addresses a
     WHERE v.address_id = a.id AND a.location_id = $1 AND v.device_id = $2`,
    [locationId, deviceId]
  );
  await pool.query(
    `INSERT INTO location_address_votes (address_id, device_id, user_id) VALUES ($1, $2, $3)`,
    [row.id, deviceId, userId]
  );
  await syncLocationRegion(locationId);
  return 'added';
}

// The location's region follows its top-voted address suggestion (the same one shown as the address).
// A top suggestion without a region leaves the location's region as it is.
async function syncLocationRegion(locationId) {
  const { rows } = await pool.query(
    `SELECT a.country_id, a.state_id, a.city_id FROM location_addresses a
     LEFT JOIN location_address_votes av ON av.address_id = a.id AND ${notBanned('av.user_id')}
     WHERE a.location_id = $1 AND ${notBanned('a.user_id')}
     GROUP BY a.id, a.country_id, a.state_id, a.city_id, a.created_at
     ORDER BY COUNT(av.address_id) DESC, a.created_at ASC LIMIT 1`,
    [locationId]
  );
  const top = rows[0];
  if (!top || !top.country_id) return;
  await pool.query('UPDATE locations SET country_id = $2, state_id = $3, city_id = $4 WHERE id = $1', [
    locationId, top.country_id, top.state_id, top.city_id,
  ]);
}

router.get(
  '/locations/:id',
  optionalUser,
  wrap(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) throw httpError(404, 'Location not found.');
    const loc = (
      await pool.query(`SELECT l.id, l.name, ${TOP_ADDRESS('l')} AS address, l.taken_down_at, l.country_id, l.state_id, l.city_id, ${REGION_NAMES('l')} FROM locations l WHERE l.id = $1`, [req.params.id])
    ).rows[0];
    if (!loc) throw httpError(404, 'Location not found.');
    const requested = req.userId
      ? (await pool.query("SELECT 1 FROM takedown_requests WHERE location_id = $1 AND user_id = $2 AND status = 'pending'", [loc.id, req.userId])).rowCount > 0
      : false;
    if (loc.taken_down_at) {
      // Taken down at the owner's request: no passwords or addresses are shown.
      return res.json({
        location: { id: loc.id, name: loc.name, address: null, takenDown: true },
        sort: 'rating',
        posts: [],
        addresses: [],
        takedownRequested: false,
      });
    }
    const sortParam = req.query.sort;
    const sort = sortParam === 'latest' || sortParam === 'bookmarks' ? sortParam : 'rating';
    const posts = await markBookmarks(
      sortPosts(await queryPosts('p.location_id = $1', [loc.id], req.headers['x-device-id'], req.userId), sort),
      req.userId
    );
    const addresses = await listAddresses(loc.id, req.headers["x-device-id"], req.userId);
    const [withLabels] = await attachLabels([{ id: loc.id }]);
    const region = { countryId: loc.country_id, stateId: loc.state_id, cityId: loc.city_id, country: loc.country, state: loc.state, city: loc.city };
    res.json({ location: { id: loc.id, name: loc.name, address: loc.address, takenDown: false, labels: withLabels.labels, region }, sort, posts, addresses, takedownRequested: requested });
  })
);

// Suggest another address for a location (corrections by other users).
router.post(
  '/locations/:id/addresses',
  auth(true),
  wrap(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) throw httpError(404, 'Location not found.');
    const address = String(req.body?.address || '').trim().replace(/\s+/g, ' ');
    if (address.length < 5 || address.length > 200) throw httpError(400, 'Address must be 5 to 200 characters.');
    const exists = await pool.query('SELECT 1 FROM locations WHERE id = $1', [req.params.id]);
    if (!exists.rowCount) throw httpError(404, 'Location not found.');
    const deviceId = deviceIdFrom(req);
    const region = await resolveRegion(req.body?.region);
    const result = await addAddressSuggestion(req.params.id, address, req.userId, deviceId, region.countryId ? region : null);
    if (result === 'duplicate') throw httpError(409, 'This address is already suggested. Agree with it instead.');
    if (result === 'limit') throw httpError(409, 'You already suggested an address for this location. Each user can correct it once.');
    res.status(201).json({ addresses: await listAddresses(req.params.id, deviceId, req.userId) });
  })
);

// Agree with an address (value 1) or withdraw agreement (value 0). One agreement per device per location.
router.post(
  '/locations/:id/addresses/:addrId/agree',
  auth(true),
  wrap(async (req, res) => {
    if (!UUID_RE.test(req.params.id) || !UUID_RE.test(req.params.addrId)) throw httpError(404, 'Address not found.');
    const deviceId = deviceIdFrom(req);
    const value = Number(req.body?.value);
    if (value !== 0 && value !== 1) throw httpError(400, 'Use 1 to agree or 0 to withdraw.');
    const found = await pool.query('SELECT 1 FROM location_addresses WHERE id = $1 AND location_id = $2', [req.params.addrId, req.params.id]);
    if (!found.rowCount) throw httpError(404, 'Address not found.');

    if (value === 0) {
      await pool.query('DELETE FROM location_address_votes WHERE address_id = $1 AND device_id = $2', [req.params.addrId, deviceId]);
    } else {
      await pool.query(
        `DELETE FROM location_address_votes v USING location_addresses a
         WHERE v.address_id = a.id AND a.location_id = $1 AND v.device_id = $2 AND v.address_id <> $3`,
        [req.params.id, deviceId, req.params.addrId]
      );
      await pool.query(
        `INSERT INTO location_address_votes (address_id, device_id, user_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [req.params.addrId, deviceId, req.userId]
      );
    }
    await syncLocationRegion(req.params.id);
    res.json({ addresses: await listAddresses(req.params.id, deviceId, req.userId) });
  })
);

// ---------- Posts ----------
// Optional username. Only used when the sharer switched "this Wi-Fi uses a username" on; then it is required.
// Returns the trimmed username, or null when the switch is off.
function usernameFrom(body) {
  if (body.usesUsername !== true) return null;
  const username = String(body.username || '').trim();
  if (username.length < 1 || username.length > 64) throw httpError(400, 'Username must be 1 to 64 characters.');
  return username;
}

router.post(
  '/posts',
  auth(true),
  wrap(async (req, res) => {
    checkPostRate(req.userId);
    await verifyTurnstile(req);
    const b = req.body || {};
    const locationName = String(b.locationName || '').trim().replace(/\s+/g, ' ');
    const address = String(b.address || '').trim().replace(/\s+/g, ' ');
    const ssid = String(b.ssid || '').trim();
    const password = String(b.password || '');
    const username = usernameFrom(b);

    if (locationName.length < 2 || locationName.length > 80) throw httpError(400, 'Location name must be 2 to 80 characters.');
    if (address && (address.length < 5 || address.length > 200)) throw httpError(400, 'Address must be 5 to 200 characters.');
    if (ssid.length < 1 || ssid.length > 32) throw httpError(400, 'SSID must be 1 to 32 characters.');
    if (password.length < 1 || password.length > 128) throw httpError(400, 'Password must be 1 to 128 characters.');

    const region = await resolveRegion(b.region);
    let location;
    if (b.locationId && UUID_RE.test(b.locationId)) {
      location = (await pool.query('SELECT id, name, taken_down_at FROM locations WHERE id = $1', [b.locationId])).rows[0];
      if (!location) throw httpError(404, 'That location no longer exists.');
      // A location that has no region yet takes the one given here. Existing regions are kept (corrections use PATCH).
      if (region.countryId) {
        await pool.query(
          `UPDATE locations SET country_id = COALESCE(country_id, $2), state_id = COALESCE(state_id, $3), city_id = COALESCE(city_id, $4)
           WHERE id = $1 AND country_id IS NULL`,
          [location.id, region.countryId, region.stateId, region.cityId]
        );
      }
    } else {
      // Every location needs a region, so a new one is refused without it (the form asks for it first).
      if (!region.countryId) throw httpError(400, 'Choose a region (country and city) for this location.');
      // Same name (ignoring case and extra spaces) reuses the existing location.
      location = (
        await pool.query(
          `INSERT INTO locations (name, normalized_name, created_by, country_id, state_id, city_id) VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (normalized_name) DO UPDATE SET name = locations.name,
             country_id = COALESCE(locations.country_id, EXCLUDED.country_id),
             state_id = COALESCE(locations.state_id, EXCLUDED.state_id),
             city_id = COALESCE(locations.city_id, EXCLUDED.city_id)
           RETURNING id, name, taken_down_at`,
          [locationName, normalizeName(locationName), req.userId, region.countryId, region.stateId, region.cityId]
        )
      ).rows[0];
    }

    if (location.taken_down_at) throw httpError(403, 'This location was taken down at the owner\'s request. New passwords cannot be added.');

    // A location has one shared address. The first one given becomes the first suggestion.
    // If the location already has an address and this one differs, it is stored as a correction
    // suggestion (the sharer agrees with it automatically). It is shown once it has more agreements.
    // Address and region are one suggestion. A share counts as a correction when its address or region
    // differs from what the location shows now (silently skipped if this user already corrected it).
    const current = (
      await pool.query(`SELECT ${TOP_ADDRESS('l')} AS address FROM locations l WHERE l.id = $1`, [location.id])
    ).rows[0]?.address || null;
    const curRegion = (await pool.query('SELECT country_id, state_id, city_id FROM locations WHERE id = $1', [location.id])).rows[0];
    const regionDiffers = !!region.countryId && !!curRegion.country_id &&
      (region.countryId !== curRegion.country_id || region.stateId !== curRegion.state_id || region.cityId !== curRegion.city_id);
    const addressDiffers = !!address && (!current || normalizeName(current) !== normalizeName(address));
    const suggestAddress = address || current;
    if (suggestAddress && (addressDiffers || regionDiffers)) {
      // Sharing with a different address or region counts as this user's one correction (silently skipped if already used)
      const hdr = String(req.headers['x-device-id'] || '');
      const shareDevice = DEVICE_RE.test(hdr) ? hdr : `user:${req.userId}`;
      await addAddressSuggestion(location.id, suggestAddress, req.userId, shareDevice, region.countryId ? region : null);
    }

    let post;
    try {
      post = (
        await pool.query(
          `INSERT INTO posts (location_id, user_id, ssid, password_enc, dedupe_key, username_enc)
           VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
          [
            location.id,
            req.userId,
            ssid,
            encryptPassword(password),
            dedupeKey(location.id, ssid, password),
            username === null ? null : encryptPassword(username),
          ]
        )
      ).rows[0];
    } catch (err) {
      if (err.code === '23505') {
        throw httpError(409, 'This password is already registered for this location and SSID.');
      }
      throw err;
    }
    // Every new post starts with the author's own thumbs up. The author cannot change or remove it.
    await pool.query(`INSERT INTO votes (post_id, user_id, device_id, value) VALUES ($1, $2, $3, 1)`, [
      post.id,
      req.userId,
      `author:${post.id}`,
    ]);

    const newAchievements = await unlockAchievements(req.userId);
    res.status(201).json({ postId: post.id, locationId: location.id, locationName: location.name, newAchievements });
  })
);

// Edit your own post (SSID and password). The location cannot be changed.
router.patch(
  '/posts/:id',
  auth(true),
  wrap(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) throw httpError(404, 'Post not found.');
    const post = (await pool.query('SELECT user_id, location_id FROM posts WHERE id = $1', [req.params.id])).rows[0];
    if (!post) throw httpError(404, 'Post not found.');
    if (post.user_id !== req.userId) throw httpError(403, 'You can only edit your own posts.');

    const ssid = String(req.body?.ssid || '').trim();
    const password = String(req.body?.password || '');
    const username = usernameFrom(req.body || {});
    if (ssid.length < 1 || ssid.length > 32) throw httpError(400, 'SSID must be 1 to 32 characters.');
    if (password.length < 1 || password.length > 128) throw httpError(400, 'Password must be 1 to 128 characters.');

    try {
      await pool.query('UPDATE posts SET ssid = $2, password_enc = $3, dedupe_key = $4, username_enc = $5 WHERE id = $1', [
        req.params.id,
        ssid,
        encryptPassword(password),
        dedupeKey(post.location_id, ssid, password),
        username === null ? null : encryptPassword(username),
      ]);
    } catch (err) {
      if (err.code === '23505') {
        throw httpError(409, 'This password is already registered for this location and SSID.');
      }
      throw err;
    }
    res.json({ ok: true });
  })
);

// Delete your own post (votes and bookmarks on it are removed too).
router.delete(
  '/posts/:id',
  auth(true),
  wrap(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) throw httpError(404, 'Post not found.');
    const post = (await pool.query('SELECT user_id FROM posts WHERE id = $1', [req.params.id])).rows[0];
    if (!post) throw httpError(404, 'Post not found.');
    if (post.user_id !== req.userId && !(await isAdminUser(req.userId))) throw httpError(403, 'You can only delete your own posts.');
    await pool.query('DELETE FROM posts WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
  })
);

router.post(
  '/posts/:id/vote',
  auth(true),
  wrap(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) throw httpError(404, 'Post not found.');
    const deviceId = deviceIdFrom(req);
    // 1 = thumbs up, -1 = thumbs down, 0 = cancel my vote
    const value = Number(req.body?.value);
    if (![1, -1, 0].includes(value)) throw httpError(400, 'Vote must be thumbs up, thumbs down, or cancel.');

    const post = (await pool.query(POST_AUTHOR_SQL, [req.params.id])).rows[0];
    if (!post) throw httpError(404, 'Post not found.');
    // A post by a banned user is hidden from everyone but its author, so nobody else can act on it.
    if (post.author_banned && post.user_id !== req.userId) throw httpError(404, 'Post not found.');
    if (post.user_id === req.userId) throw httpError(403, "You can't vote on your own password.");

    // One row per device and post: voting again changes it, value 0 removes it.
    if (value === 0) {
      await pool.query('DELETE FROM votes WHERE post_id = $1 AND device_id = $2', [req.params.id, deviceId]);
    } else {
      await pool.query(
        `INSERT INTO votes (post_id, user_id, device_id, value) VALUES ($1, $2, $3, $4)
         ON CONFLICT (post_id, device_id) DO UPDATE SET value = EXCLUDED.value, user_id = EXCLUDED.user_id`,
        [req.params.id, req.userId, deviceId, value]
      );
    }

    const newAchievements = await unlockAchievements(req.userId);
    await unlockAchievements(post.user_id); // the author may unlock "popular post" achievements too
    const tally = (
      await pool.query(
        `SELECT COUNT(*) FILTER (WHERE value = 1)::int AS up, COUNT(*) FILTER (WHERE value = -1)::int AS down
         FROM votes WHERE post_id = $1 AND (${notBanned('user_id')} OR user_id = $2)`,
        [req.params.id, req.userId || null]
      )
    ).rows[0];
    res.json({ myVote: value === 0 ? null : value, up: tally.up, down: tally.down, newAchievements });
  })
);

// ---------- Guided tour ----------
router.post(
  '/me/tour-done',
  auth(true),
  wrap(async (req, res) => {
    await pool.query('UPDATE users SET tour_done = true WHERE id = $1', [req.userId]);
    res.json({ ok: true });
  })
);

// ---------- Bookmarks (private to the signed-in user) ----------
router.get(
  '/me/bookmarks',
  auth(true),
  wrap(async (req, res) => {
    const posts = await queryPosts(
      'p.id IN (SELECT post_id FROM bookmarks WHERE user_id = $1)',
      [req.userId],
      req.headers['x-device-id'],
      req.userId
    );
    res.json({ posts: posts.map((p) => ({ ...p, bookmarked: true })) });
  })
);

router.post(
  '/posts/:id/bookmark',
  auth(true),
  wrap(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) throw httpError(404, 'Post not found.');
    const post = (await pool.query(POST_AUTHOR_SQL, [req.params.id])).rows[0];
    if (!post) throw httpError(404, 'Post not found.');
    if (post.author_banned && post.user_id !== req.userId) throw httpError(404, 'Post not found.');
    await pool.query(
      'INSERT INTO bookmarks (user_id, post_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [req.userId, req.params.id]
    );
    res.json({ bookmarked: true });
  })
);

router.delete(
  '/posts/:id/bookmark',
  auth(true),
  wrap(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) throw httpError(404, 'Post not found.');
    await pool.query('DELETE FROM bookmarks WHERE user_id = $1 AND post_id = $2', [req.userId, req.params.id]);
    res.json({ bookmarked: false });
  })
);

// ---------- Users ----------
router.get(
  '/users/:id',
  optionalUser,
  wrap(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) throw httpError(404, 'User not found.');
    const profile = await buildProfile(req.params.id);
    if (!profile) throw httpError(404, 'User not found.');
    const posts = await markBookmarks(await queryPosts('p.user_id = $1', [req.params.id], req.headers['x-device-id'], req.userId), req.userId);
    const flag = (await pool.query('SELECT banned_at FROM users WHERE id = $1', [req.params.id])).rows[0];
    const block = (req.userId && (await pool.query('SELECT 1 FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2', [req.userId, req.params.id])).rows[0]) || null;
    res.json({ profile, posts, banned: !!flag?.banned_at, blocked: !!block });
  })
);

// ---------- Feedback (any signed-in user) ----------
router.post(
  '/feedback',
  auth(true),
  wrap(async (req, res) => {
    const message = String(req.body?.message || '').trim();
    if (message.length < 5 || message.length > 1000) throw httpError(400, 'Feedback must be 5 to 1000 characters.');
    await pool.query('INSERT INTO feedback (user_id, message) VALUES ($1, $2)', [req.userId, message]);
    res.status(201).json({ ok: true });
  })
);

// ---------- Takedown requests ----------
// A signed-in user asks for a location to be taken down, with a note. An admin decides.
router.post(
  '/locations/:id/takedown',
  auth(true),
  wrap(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) throw httpError(404, 'Location not found.');
    const loc = (await pool.query('SELECT id, taken_down_at FROM locations WHERE id = $1', [req.params.id])).rows[0];
    if (!loc) throw httpError(404, 'Location not found.');
    if (loc.taken_down_at) throw httpError(409, 'This location is already taken down.');
    if (await isAdminUser(req.userId)) {
      // Admins take a location down directly, without the owner's confirmation.
      await pool.query('UPDATE locations SET taken_down_at = now() WHERE id = $1', [loc.id]);
      return res.json({ ok: true, takenDown: true });
    }
    if (req.body?.ownerConfirmed !== true) throw httpError(400, 'Only the owner of this location can request a takedown. Please confirm that you are the owner.');
    const note = String(req.body?.note || '').trim();
    if (note.length < 10 || note.length > 500) throw httpError(400, 'Please explain the takedown in 10 to 500 characters.');
    try {
      await pool.query(
        'INSERT INTO takedown_requests (location_id, user_id, note, owner_confirmed) VALUES ($1, $2, $3, true)',
        [loc.id, req.userId, note]
      );
    } catch (err) {
      if (err.code === '23505') throw httpError(409, 'You already requested a takedown for this location.');
      throw err;
    }
    res.status(201).json({ ok: true, takedownRequested: true });
  })
);

// ---------- Reports and bans ----------
router.post(
  '/posts/:id/report',
  auth(true),
  wrap(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) throw httpError(404, 'Post not found.');
    const post = (await pool.query(POST_AUTHOR_SQL, [req.params.id])).rows[0];
    if (!post) throw httpError(404, 'Post not found.');
    if (post.author_banned && post.user_id !== req.userId) throw httpError(404, 'Post not found.');
    if (post.user_id === req.userId) throw httpError(403, "You can't report your own password.");
    const reason = String(req.body?.reason || '').trim();
    if (!REPORT_REASONS.includes(reason)) throw httpError(400, 'Choose a reason for the report.');
    const note = String(req.body?.note || '').trim().slice(0, 300) || null;
    try {
      await pool.query('INSERT INTO post_reports (post_id, user_id, reason, note) VALUES ($1, $2, $3, $4)', [req.params.id, req.userId, reason, note]);
    } catch (err) {
      if (err.code === '23505') throw httpError(409, 'You already reported this password.');
      throw err;
    }
    res.status(201).json({ ok: true });
  })
);

async function reportList() {
  const { rows } = await pool.query(
    "SELECT r.id, r.reason, r.note, r.created_at, r.read_at, r.status, r.post_id, " +
      "COALESCE(p.ssid, r.snap_ssid) AS ssid, COALESCE(l.name, r.snap_location) AS location_name, " +
      "COALESCE(p.location_id, r.snap_location_id) AS location_id, " +
      "COALESCE(p.password_enc, r.snap_password_enc) AS password_enc, " +
      "COALESCE(p.username_enc, r.snap_username_enc) AS username_enc, " +
      "COALESCE(u.id, r.snap_author_id) AS author_id, COALESCE(u.display_name, r.snap_author) AS author, " +
      "ru.id AS reporter_id, ru.display_name AS reporter, " +
      `(SELECT COUNT(*) FROM post_reports x WHERE x.post_id = r.post_id AND x.status = 'pending' AND ${notBanned('x.user_id')})::int AS pending_for_post ` +
      "FROM post_reports r " +
      "LEFT JOIN posts p ON p.id = r.post_id " +
      "LEFT JOIN locations l ON l.id = p.location_id " +
      "LEFT JOIN users u ON u.id = p.user_id " +
      "LEFT JOIN users ru ON ru.id = r.user_id " +
      "ORDER BY r.created_at DESC LIMIT 300"
  );
  return rows.map((r) => ({
    id: r.id,
    reason: r.reason,
    note: r.note,
    createdAt: r.created_at,
    postId: r.post_id,
    locationId: r.location_id,
    ssid: r.ssid,
    location: r.location_name,
    password: r.password_enc ? decryptPassword(r.password_enc) : null,
    username: r.username_enc ? decryptPassword(r.username_enc) : null,
    authorId: r.author_id,
    author: r.author,
    reporterId: r.reporter_id,
    reporter: r.reporter || 'Deleted account',
    pendingForPost: r.pending_for_post,
    readAt: r.read_at,
    status: r.status,
  }));
}
router.get(
  '/admin/reports',
  requireAdmin,
  wrap(async (_req, res) => {
    res.json({ reports: await reportList() });
  })
);

// Deleting the post also removes its reports (the foreign key cascades).
router.post(
  '/admin/reports/:id/delete-post',
  requireAdmin,
  wrap(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) throw httpError(404, 'Report not found.');
    const r = (await pool.query('SELECT post_id FROM post_reports WHERE id = $1', [req.params.id])).rows[0];
    if (!r) throw httpError(404, 'Report not found.');
    // Keep the reports (greyed out in the admin inbox): save what they were about first.
    await pool.query(
      "UPDATE post_reports r SET snap_ssid = p.ssid, snap_location = l.name, snap_author = u.display_name, " +
        "snap_location_id = p.location_id, snap_author_id = p.user_id, snap_password_enc = p.password_enc, snap_username_enc = p.username_enc, " +
        "status = 'dismissed', decided_at = now(), read_at = COALESCE(r.read_at, now()) " +
        "FROM posts p JOIN locations l ON l.id = p.location_id JOIN users u ON u.id = p.user_id " +
        "WHERE p.id = $1 AND r.post_id = p.id",
      [r.post_id]
    );
    await pool.query('DELETE FROM posts WHERE id = $1', [r.post_id]);
    res.json({ reports: await reportList() });
  })
);

router.post(
  '/admin/reports/:id/dismiss',
  requireAdmin,
  wrap(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) throw httpError(404, 'Report not found.');
    await pool.query(
      "UPDATE post_reports SET status = 'dismissed', decided_at = now(), read_at = COALESCE(read_at, now()) WHERE post_id = (SELECT post_id FROM post_reports WHERE id = $1) AND status = 'pending'",
      [req.params.id]
    );
    res.json({ reports: await reportList() });
  })
);

router.post(
  '/admin/users/:id/ban',
  requireAdmin,
  wrap(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) throw httpError(404, 'User not found.');
    if (req.params.id === req.userId) throw httpError(400, "You can't ban yourself.");
    const target = (await pool.query('SELECT id FROM users WHERE id = $1', [req.params.id])).rows[0];
    if (!target) throw httpError(404, 'User not found.');
    if (await isAdminUser(req.params.id)) throw httpError(400, "You can't ban an admin.");
    await banUser(req.params.id);
    res.json({ ok: true, banned: true });
  })
);

router.post(
  '/admin/users/:id/unban',
  requireAdmin,
  wrap(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) throw httpError(404, 'User not found.');
    // Decided: a banned user cannot be unbanned.
    throw httpError(400, 'Banned users cannot be unbanned.');
  })
);

// ---------- Account reports ----------
const USER_REPORT_REASONS = ['Spam or scam', 'Harassment', 'Fake account', 'Shares private or harmful content', 'Other'];

router.post(
  '/users/:id/report',
  auth(true),
  wrap(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) throw httpError(404, 'User not found.');
    if (req.params.id === req.userId) throw httpError(403, "You can't report yourself.");
    const target = (await pool.query('SELECT id FROM users WHERE id = $1', [req.params.id])).rows[0];
    if (!target) throw httpError(404, 'User not found.');
    const reason = String(req.body?.reason || '').trim();
    if (!USER_REPORT_REASONS.includes(reason)) throw httpError(400, 'Choose a reason for the report.');
    const note = String(req.body?.note || '').trim().slice(0, 300) || null;
    try {
      await pool.query('INSERT INTO user_reports (reported_user_id, user_id, reason, note) VALUES ($1, $2, $3, $4)', [req.params.id, req.userId, reason, note]);
    } catch (err) {
      if (err.code === '23505') throw httpError(409, 'You already reported this user.');
      throw err;
    }
    res.status(201).json({ ok: true });
  })
);

// Block a player: their posts are hidden from you (everywhere the app lists posts). Reversible.
router.post(
  '/users/:id/block',
  auth(true),
  wrap(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) throw httpError(404, 'User not found.');
    if (req.params.id === req.userId) throw httpError(403, "You can't block yourself.");
    const target = (await pool.query('SELECT id FROM users WHERE id = $1', [req.params.id])).rows[0];
    if (!target) throw httpError(404, 'User not found.');
    await pool.query(
      'INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [req.userId, req.params.id]
    );
    res.json({ ok: true, blocked: true });
  })
);

router.delete(
  '/users/:id/block',
  auth(true),
  wrap(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) throw httpError(404, 'User not found.');
    await pool.query('DELETE FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2', [req.userId, req.params.id]);
    res.json({ ok: true, blocked: false });
  })
);

async function userReportList() {
  const { rows } = await pool.query(
    `SELECT r.id, r.reason, r.note, r.created_at, r.read_at, r.status, t.id AS user_id, t.display_name AS reported,
            t.auth_type, t.banned_at, ru.id AS reporter_id, ru.display_name AS reporter,
            (SELECT COUNT(*) FROM user_reports x WHERE x.reported_user_id = t.id AND x.status = 'pending' AND ${notBanned('x.user_id')})::int AS pending_for_user
     FROM user_reports r
     JOIN users t ON t.id = r.reported_user_id
     LEFT JOIN users ru ON ru.id = r.user_id
     ORDER BY r.created_at DESC
     LIMIT 300`
  );
  return rows.map((r) => ({
    id: r.id,
    reason: r.reason,
    note: r.note,
    createdAt: r.created_at,
    userId: r.user_id,
    reporterId: r.reporter_id,
    reported: r.reported,
    banned: !!r.banned_at,
    reporter: r.reporter || 'Deleted account',
    pendingForUser: r.pending_for_user,
    readAt: r.read_at,
    status: r.status,
  }));
}

router.get(
  '/admin/user-reports',
  requireAdmin,
  wrap(async (_req, res) => {
    res.json({ reports: await userReportList() });
  })
);

router.post(
  '/admin/user-reports/:id/dismiss',
  requireAdmin,
  wrap(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) throw httpError(404, 'Report not found.');
    await pool.query(
      "UPDATE user_reports SET status = 'dismissed', decided_at = now(), read_at = COALESCE(read_at, now()) WHERE reported_user_id = (SELECT reported_user_id FROM user_reports WHERE id = $1) AND status = 'pending'",
      [req.params.id]
    );
    res.json({ reports: await userReportList() });
  })
);

router.post(
  '/admin/user-reports/:id/ban',
  requireAdmin,
  wrap(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) throw httpError(404, 'Report not found.');
    const r = (await pool.query('SELECT reported_user_id FROM user_reports WHERE id = $1', [req.params.id])).rows[0];
    if (!r) throw httpError(404, 'Report not found.');
    if (r.reported_user_id === req.userId) throw httpError(400, "You can't ban yourself.");
    if (await isAdminUser(r.reported_user_id)) throw httpError(400, "You can't ban an admin.");
    await banUser(r.reported_user_id);
    await pool.query(
      "UPDATE user_reports SET status = 'dismissed', decided_at = now(), read_at = COALESCE(read_at, now()) WHERE reported_user_id = $1 AND status = 'pending'",
      [r.reported_user_id]
    );
    res.json({ reports: await userReportList() });
  })
);

// ---------- Mark as read (admin inbox) ----------
const READ_TABLES = { feedback: 'feedback', takedowns: 'takedown_requests', 'post-reports': 'post_reports', 'user-reports': 'user_reports' };

router.post(
  '/admin/read/:kind/:id',
  requireAdmin,
  wrap(async (req, res) => {
    const table = READ_TABLES[req.params.kind];
    if (!table) throw httpError(404, 'Unknown list.');
    if (!UUID_RE.test(req.params.id)) throw httpError(404, 'Not found.');
    await pool.query(`UPDATE ${table} SET read_at = now() WHERE id = $1 AND read_at IS NULL`, [req.params.id]);
    res.json({ ok: true });
  })
);

router.post(
  '/admin/read-all/:kind',
  requireAdmin,
  wrap(async (req, res) => {
    const table = READ_TABLES[req.params.kind];
    if (!table) throw httpError(404, 'Unknown list.');
    await pool.query(`UPDATE ${table} SET read_at = now() WHERE read_at IS NULL`);
    res.json({ ok: true });
  })
);

// ---------- Admin ----------
router.get(
  '/admin/feedback',
  requireAdmin,
  wrap(async (_req, res) => {
    const { rows } = await pool.query(
      `SELECT f.id, f.message, f.created_at, f.read_at, f.user_id, u.display_name, u.auth_type
       FROM feedback f LEFT JOIN users u ON u.id = f.user_id
       ORDER BY f.created_at DESC LIMIT 500`
    );
    res.json({
      feedback: rows.map((r) => ({
        id: r.id,
        message: r.message,
        createdAt: r.created_at,
        fromId: r.user_id,
        from: r.display_name || 'Deleted account',
        authType: r.auth_type || null,
        readAt: r.read_at,
      })),
    });
  })
);

async function takedownList() {
  const { rows } = await pool.query(
    `SELECT t.id, t.note, t.owner_confirmed, t.status, t.created_at, t.decided_at, t.read_at,
            l.id AS location_id, l.name AS location_name, l.taken_down_at,
            u.id AS requester_id, u.display_name AS requester
     FROM takedown_requests t
     JOIN locations l ON l.id = t.location_id
     LEFT JOIN users u ON u.id = t.user_id
     ORDER BY (t.status = 'pending') DESC, t.created_at DESC
     LIMIT 500`
  );
  return rows.map((r) => ({
    id: r.id,
    note: r.note,
    ownerConfirmed: r.owner_confirmed,
    status: r.status,
    createdAt: r.created_at,
    decidedAt: r.decided_at,
    readAt: r.read_at,
    requesterId: r.requester_id,
    requester: r.requester || 'Deleted account',
    location: { id: r.location_id, name: r.location_name, takenDown: !!r.taken_down_at },
  }));
}

router.get(
  '/admin/takedowns',
  requireAdmin,
  wrap(async (_req, res) => {
    res.json({ takedowns: await takedownList() });
  })
);

// Accepting hides every password at the location (including bookmarks) and blocks new ones.
router.post(
  '/admin/takedowns/:id/accept',
  requireAdmin,
  wrap(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) throw httpError(404, 'Request not found.');
    const reqRow = (await pool.query('SELECT location_id, status FROM takedown_requests WHERE id = $1', [req.params.id])).rows[0];
    if (!reqRow) throw httpError(404, 'Request not found.');
    if (reqRow.status !== 'pending') throw httpError(409, 'This request was already decided.');
    const tx = await pool.connect();
    try {
      await tx.query('BEGIN');
      await tx.query(
        "UPDATE takedown_requests SET status = 'accepted', decided_at = now(), read_at = COALESCE(read_at, now()) WHERE location_id = $1 AND status = 'pending'",
        [reqRow.location_id]
      );
      await tx.query('UPDATE locations SET taken_down_at = COALESCE(taken_down_at, now()) WHERE id = $1', [reqRow.location_id]);
      await tx.query('COMMIT');
    } catch (err) {
      await tx.query('ROLLBACK');
      throw err;
    } finally {
      tx.release();
    }
    res.json({ takedowns: await takedownList() });
  })
);

router.post(
  '/admin/takedowns/:id/reject',
  requireAdmin,
  wrap(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) throw httpError(404, 'Request not found.');
    const result = await pool.query(
      "UPDATE takedown_requests SET status = 'rejected', decided_at = now(), read_at = COALESCE(read_at, now()) WHERE id = $1 AND status = 'pending'",
      [req.params.id]
    );
    if (!result.rowCount) throw httpError(409, 'This request was not found or already decided.');
    res.json({ takedowns: await takedownList() });
  })
);

// Delete the signed-in account. Its posts, votes, bookmarks, achievements and reports it made are removed by the
// database (ON DELETE CASCADE / SET NULL). Reports about its posts are kept as snapshots where they already exist.
router.delete(
  '/me',
  auth(true),
  wrap(async (req, res) => {
    const { rowCount } = await pool.query('DELETE FROM users WHERE id = $1', [req.userId]);
    if (!rowCount) throw httpError(404, 'Account not found.');
    res.json({ ok: true });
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
