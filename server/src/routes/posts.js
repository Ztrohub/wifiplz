// Share, edit, delete, vote on, bookmark and report a password.
import { Router } from 'express';
import { UUID_RE, DEVICE_RE, wrap, httpError, auth, deviceIdFrom } from '../http.js';
import { notBanned, POST_AUTHOR_SQL, TOP_ADDRESS } from '../sql.js';
import { isAdminUser } from '../services/profiles.js';
import { networkFrom, reservePost, verifyTurnstile } from '../services/posts.js';
import { addAddressSuggestion, findOrCreateLocation, moveLocation, resolveRegion, TAKEN_DOWN } from '../services/locations.js';
import { decryptPassword, dedupeKey, encryptPassword, normalizeName, unlockAchievements } from '../lib.js';
import { pool } from '../db.js';

const router = Router();

const REPORT_REASONS = ['Offensive or harmful', 'Spam or fake', 'Place should not be shared', 'Other'];

router.post(
  '/posts',
  auth(true),
  wrap(async (req, res) => {
    const release = reservePost(req.userId);
    try {
      res.status(201).json(await sharePost(req));
    } catch (err) {
      release();
      throw err;
    }
  })
);

async function sharePost(req) {
  const b = req.body || {};
  const locationName = String(b.locationName || '').trim().replace(/\s+/g, ' ');
  const address = String(b.address || '').trim().replace(/\s+/g, ' ');
  const { ssid, security, password, username } = networkFrom(b);

  if (locationName.length < 2 || locationName.length > 80) throw httpError(400, 'Location name must be 2 to 80 characters.');
  if (address && (address.length < 5 || address.length > 200)) throw httpError(400, 'Address must be 5 to 200 characters.');
  // The bot check comes after the free checks: its token works once, and a typo should not use it up.
  await verifyTurnstile(req);

  const region = await resolveRegion(b.region);
  let location;
  if (b.locationId && UUID_RE.test(b.locationId)) {
    location = (await pool.query('SELECT id, name, taken_down_at FROM locations WHERE id = $1', [b.locationId])).rows[0];
    if (!location) throw httpError(404, 'That location no longer exists.');
    // A location that has no region yet takes the one given here. Existing regions are kept.
    if (region.countryId) {
      await moveLocation(location.id, region.countryId, region.stateId, region.cityId, true);
    }
  } else {
    // Every location needs a region, so a new one is refused without it (the form asks for it first).
    if (!region.countryId) throw httpError(400, 'Choose a region (country and city) for this location.');
    // Same name in the same region (ignoring case and extra spaces) reuses the existing location.
    location = await findOrCreateLocation(locationName, region, req.userId);
  }

  if (location.taken_down_at) throw httpError(403, TAKEN_DOWN);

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
        `INSERT INTO posts (location_id, user_id, ssid, password_enc, dedupe_key, username_enc, security)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [
          location.id,
          req.userId,
          ssid,
          encryptPassword(password),
          dedupeKey(location.id, ssid, password),
          username === null ? null : encryptPassword(username),
          security,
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
  return { postId: post.id, locationId: location.id, locationName: location.name, newAchievements };
}

// Edit your own post (network details). The location cannot be changed.
// Votes are about the old details, so a real change removes them. The author's own thumbs up starts again.
router.patch(
  '/posts/:id',
  auth(true),
  wrap(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) throw httpError(404, 'Post not found.');
    const tx = await pool.connect();
    try {
      await tx.query('BEGIN');
      const post = (
        await tx.query('SELECT user_id, location_id, ssid, security, password_enc, username_enc FROM posts WHERE id = $1 FOR UPDATE', [req.params.id])
      ).rows[0];
      if (!post) throw httpError(404, 'Post not found.');
      if (post.user_id !== req.userId) throw httpError(403, 'You can only edit your own posts.');
      // Older app versions do not send `security`: the post keeps the one it has.
      const { ssid, security, password, username } = networkFrom({ security: post.security, ...req.body });
      const oldUsername = post.username_enc ? decryptPassword(post.username_enc) : null;
      const changed =
        post.ssid !== ssid || post.security !== security || oldUsername !== username || decryptPassword(post.password_enc) !== password;
      if (changed) {
        await tx.query(
          `UPDATE posts SET ssid = $2, password_enc = $3, dedupe_key = $4, username_enc = $5, security = $6, changed_at = now()
           WHERE id = $1`,
          [
            req.params.id,
            ssid,
            encryptPassword(password),
            dedupeKey(post.location_id, ssid, password),
            username === null ? null : encryptPassword(username),
            security,
          ]
        );
        await tx.query("DELETE FROM votes WHERE post_id = $1 AND device_id NOT LIKE 'author:%'", [req.params.id]);
        await tx.query("UPDATE votes SET created_at = now() WHERE post_id = $1 AND device_id LIKE 'author:%'", [req.params.id]);
      }
      await tx.query('COMMIT');
      res.json({ ok: true, votesReset: changed });
    } catch (err) {
      await tx.query('ROLLBACK');
      if (err.code === '23505') {
        throw httpError(409, 'This password is already registered for this location and SSID.');
      }
      throw err;
    } finally {
      tx.release();
    }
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

    // One vote per account and per device: voting again replaces it, value 0 removes it.
    const tx = await pool.connect();
    try {
      await tx.query('BEGIN');
      // Votes on the same post wait for each other, so two quick taps cannot both be counted.
      const locked = await tx.query('SELECT 1 FROM posts WHERE id = $1 FOR UPDATE', [req.params.id]);
      if (!locked.rowCount) throw httpError(404, 'Post not found.');
      await tx.query("DELETE FROM votes WHERE post_id = $1 AND (device_id = $2 OR user_id = $3) AND device_id NOT LIKE 'author:%'", [
        req.params.id,
        deviceId,
        req.userId,
      ]);
      if (value !== 0) {
        await tx.query('INSERT INTO votes (post_id, user_id, device_id, value) VALUES ($1, $2, $3, $4)', [req.params.id, req.userId, deviceId, value]);
      }
      await tx.query('COMMIT');
    } catch (err) {
      await tx.query('ROLLBACK');
      throw err;
    } finally {
      tx.release();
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

export default router;
