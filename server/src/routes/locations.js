// Location lists, one location, address corrections and takedown requests.
import { Router } from 'express';
import { publicCache, CACHE_LIST, UUID_RE, wrap, httpError, auth, optionalUser, deviceIdFrom } from '../http.js';
import { notBanned, REGION_NAMES, regionFilterSql, VISIBLE_POST, TOP_ADDRESS } from '../sql.js';
import { isAdminUser } from '../services/profiles.js';
import { markBookmarks, pageFrom, queryPosts } from '../services/posts.js';
import { resolveRegion, attachLabels, listAddresses, addAddressSuggestion, syncLocationRegion } from '../services/locations.js';
import { normalizeName, similarity } from '../lib.js';
import { pool } from '../db.js';

const router = Router();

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
    const { rows } = await pool.query(`SELECT l.id, l.name, ${TOP_ADDRESS('l')} AS address, l.normalized_name, l.country_id, l.state_id, l.city_id, ${REGION_NAMES('l')} FROM locations l WHERE l.taken_down_at IS NULL${filter} AND ${VISIBLE_POST('l')} LIMIT 2000`, params);
    const sameRegion = (r) =>
      r.country_id === (Number(req.query.countryId) || null) && r.state_id === (Number(req.query.stateId) || null) && r.city_id === (Number(req.query.cityId) || null);
    const suggestions = rows
      // The same name in exactly this region is the same location, not a suggestion. In another region it is one.
      .filter((r) => r.normalized_name !== norm || !sameRegion(r))
      .map((r) => {
        const contains = r.normalized_name.includes(norm) || norm.includes(r.normalized_name);
        return { ...r, score: contains ? Math.max(0.6, similarity(norm, r.normalized_name)) : similarity(norm, r.normalized_name) };
      })
      .filter((r) => r.score >= 0.5)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map(({ id, name: n, address, city, state, country, score }) => ({ id, name: n, address, city, state, country, score: Number(score.toFixed(2)) }));
    res.json({ locations: suggestions });
  })
);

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
        total: 0,
        addresses: [],
        takedownRequested: false,
      });
    }
    const sortParam = req.query.sort;
    const sort = sortParam === 'latest' || sortParam === 'bookmarks' ? sortParam : 'rating';
    const list = await queryPosts('p.location_id = $1', [loc.id], req.headers['x-device-id'], req.userId, { sort, page: pageFrom(req.query) });
    const posts = await markBookmarks(list.posts, req.userId);
    const addresses = await listAddresses(loc.id, req.headers["x-device-id"], req.userId);
    const [withLabels] = await attachLabels([{ id: loc.id }]);
    const region = { countryId: loc.country_id, stateId: loc.state_id, cityId: loc.city_id, country: loc.country, state: loc.state, city: loc.city };
    res.json({ location: { id: loc.id, name: loc.name, address: loc.address, takenDown: false, labels: withLabels.labels, region }, sort, posts, total: list.total, addresses, takedownRequested: requested });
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

// Agree with an address (value 1) or withdraw agreement (value 0). One agreement per account and device per location.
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
      await pool.query('DELETE FROM location_address_votes WHERE address_id = $1 AND (device_id = $2 OR user_id = $3)', [req.params.addrId, deviceId, req.userId]);
    } else {
      await pool.query(
        `DELETE FROM location_address_votes v USING location_addresses a
         WHERE v.address_id = a.id AND a.location_id = $1 AND (v.device_id = $2 OR v.user_id = $3)`,
        [req.params.id, deviceId, req.userId]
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

export default router;
