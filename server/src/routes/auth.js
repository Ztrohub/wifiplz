// Guest and Google sign-in.
import { Router } from 'express';
import { OAuth2Client } from 'google-auth-library';
import { DEVICE_RE, issueToken, wrap, httpError, auth } from '../http.js';
import { buildProfile } from '../services/profiles.js';
import { unlockAchievements, randomGuestName } from '../lib.js';
import { pool } from '../db.js';

const router = Router();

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
            // One vote per account: when both voted on the same post, the account's own vote stays.
            await tx.query(
              `DELETE FROM votes g USING votes a
               WHERE g.user_id = $1 AND a.user_id = $2 AND g.post_id = a.post_id
                 AND g.device_id NOT LIKE 'author:%' AND a.device_id NOT LIKE 'author:%'`,
              [guest.id, existing.id]
            );
            await tx.query('UPDATE votes SET user_id = $2 WHERE user_id = $1', [guest.id, existing.id]);
            // Nobody votes on their own post: drop votes the two accounts gave each other.
            await tx.query(
              `DELETE FROM votes v USING posts p
               WHERE v.post_id = p.id AND p.user_id = $1 AND v.user_id = $1 AND v.device_id NOT LIKE 'author:%'`,
              [existing.id]
            );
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

export default router;
