// Other players' profiles, reports and blocks. Also feedback.
import { Router } from 'express';
import { UUID_RE, wrap, httpError, auth, optionalUser } from '../http.js';
import { buildProfile } from '../services/profiles.js';
import { markBookmarks, pageFrom, queryPosts } from '../services/posts.js';
import { pool } from '../db.js';

const router = Router();

router.get(
  '/users/:id',
  optionalUser,
  wrap(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) throw httpError(404, 'User not found.');
    const profile = await buildProfile(req.params.id);
    if (!profile) throw httpError(404, 'User not found.');
    const list = await queryPosts('p.user_id = $1', [req.params.id], req.headers['x-device-id'], req.userId, { page: pageFrom(req.query) });
    const posts = await markBookmarks(list.posts, req.userId);
    const flag = (await pool.query('SELECT banned_at FROM users WHERE id = $1', [req.params.id])).rows[0];
    const block = (req.userId && (await pool.query('SELECT 1 FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2', [req.userId, req.params.id])).rows[0]) || null;
    res.json({ profile, posts, total: list.total, banned: !!flag?.banned_at, blocked: !!block });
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

export default router;
