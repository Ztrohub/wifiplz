// Admin panel: reports, bans, takedowns, feedback and the inbox.
import { Router } from 'express';
import { UUID_RE, wrap, httpError } from '../http.js';
import { notBanned } from '../sql.js';
import { banUser, isAdminUser, requireAdmin } from '../services/profiles.js';
import { decryptPassword } from '../lib.js';
import { pool } from '../db.js';

const router = Router();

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

export default router;
