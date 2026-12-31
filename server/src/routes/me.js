// The signed-in player's own data.
import { Router } from 'express';
import { wrap, httpError, auth } from '../http.js';
import { buildProfile } from '../services/profiles.js';
import { pageFrom, queryPosts } from '../services/posts.js';
import { resolveRegion } from '../services/locations.js';
import { pool } from '../db.js';

const router = Router();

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
    res.json(await queryPosts('p.user_id = $1', [req.userId], req.headers['x-device-id'], req.userId, { page: pageFrom(req.query) }));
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
    const { posts } = await queryPosts(
      'p.id IN (SELECT post_id FROM bookmarks WHERE user_id = $1)',
      [req.userId],
      req.headers['x-device-id'],
      req.userId
    );
    res.json({ posts: posts.map((p) => ({ ...p, bookmarked: true })) });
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

export default router;
