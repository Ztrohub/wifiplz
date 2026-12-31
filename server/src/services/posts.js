// Wi-Fi password posts: the shared list query, sorting, limits and input checks.
import { httpError } from '../http.js';
import { notBanned, TOP_ADDRESS } from '../sql.js';
import { levelsFor } from './profiles.js';
import { decryptPassword, wilsonLowerBound } from '../lib.js';
import { pool } from '../db.js';

// Adds `bookmarked` to each post for the signed-in user.
export async function markBookmarks(posts, userId) {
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

// Rate limit for sharing: at most POST_LIMIT_PER_HOUR new passwords per account per hour (kept in memory).
// A place is reserved before the checks run and given back when the share fails, so mistakes cost nothing.
const HOUR_MS = 3600000;
const postTimes = new Map();
const postLimit = () => Number(process.env.POST_LIMIT_PER_HOUR) || 10;
export function reservePost(userId) {
  const now = Date.now();
  const recent = (postTimes.get(userId) || []).filter((slot) => now - slot.at < HOUR_MS);
  if (recent.length >= postLimit()) {
    throw httpError(429, 'You shared many passwords in a short time. Please wait a while before sharing again.');
  }
  const slot = { at: now };
  recent.push(slot);
  postTimes.set(userId, recent);
  return () => postTimes.set(userId, (postTimes.get(userId) || []).filter((s) => s !== slot));
}
// Forget accounts that have not shared in the last hour.
setInterval(() => {
  for (const [id, slots] of postTimes) {
    if (!slots.some((s) => Date.now() - s.at < HOUR_MS)) postTimes.delete(id);
  }
}, HOUR_MS).unref();

// Cloudflare Turnstile (anti-bot check). Skipped when TURNSTILE_SECRET_KEY is not set, for local development.
export async function verifyTurnstile(req) {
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

// Shared query for every list of posts. `where` is trusted SQL, values go in `params`.
// Returns { posts, total }. `page` is { limit, offset } from pageFrom(), or null for the whole list.
export async function queryPosts(where, params, deviceId, viewerId = null, { sort = 'latest', page = null } = {}) {
  const deviceParam = `$${params.length + 1}`;
  const viewerParam = `$${params.length + 2}`;
  const { rows } = await pool.query(
    `SELECT p.id, p.ssid, p.password_enc, p.username_enc, p.security, p.address, p.created_at, p.changed_at, p.user_id,
            l.id AS location_id, l.name AS location_name, ${TOP_ADDRESS('l')} AS location_address,
            u.display_name, u.auth_type, u.avatar_url,
            COALESCE(SUM(POWER(0.5, EXTRACT(EPOCH FROM (now() - v.created_at)) / 86400.0 / 14)) FILTER (WHERE v.value = 1), 0)::float8 AS up_w,
            COALESCE(SUM(POWER(0.5, EXTRACT(EPOCH FROM (now() - v.created_at)) / 86400.0 / 14)) FILTER (WHERE v.value = -1), 0)::float8 AS dn_w,
            COUNT(v.id) FILTER (WHERE v.value = 1)::int AS up_n,
            COUNT(v.id) FILTER (WHERE v.value = -1)::int AS down_n,
            MAX(v.created_at) FILTER (WHERE v.value = 1 AND v.device_id NOT LIKE 'author:%') AS confirmed_at,
            (SELECT mv.value FROM votes mv
              WHERE mv.post_id = p.id AND mv.device_id NOT LIKE 'author:%' AND (mv.user_id = ${viewerParam} OR mv.device_id = ${deviceParam})
              ORDER BY (mv.user_id = ${viewerParam}) DESC NULLS LAST LIMIT 1) AS my_vote,
            (SELECT COUNT(*) FROM bookmarks bk WHERE bk.post_id = p.id AND ${notBanned('bk.user_id')})::int AS bookmark_count
     FROM posts p
     JOIN locations l ON l.id = p.location_id
     JOIN users u ON u.id = p.user_id
     LEFT JOIN votes v ON v.post_id = p.id
       AND (${notBanned('v.user_id')} OR v.user_id = ${viewerParam})
     WHERE (${where}) AND l.taken_down_at IS NULL AND (u.banned_at IS NULL OR p.user_id = ${viewerParam})
       AND NOT EXISTS (SELECT 1 FROM user_blocks ub WHERE ub.blocker_id = ${viewerParam} AND ub.blocked_id = p.user_id)
     GROUP BY p.id, l.id, u.id
     ORDER BY p.created_at DESC, p.id`,
    [...params, deviceId || '', viewerId]
  );
  const ranked = sortPosts(
    rows.map((r) => ({
      row: r,
      createdAt: r.created_at,
      up: r.up_n,
      total: r.up_n + r.down_n,
      bookmarks: r.bookmark_count,
      score: wilsonLowerBound(r.up_w, r.up_w + r.dn_w),
    })),
    sort
  );
  // Only the posts of this page are decrypted.
  const shown = page ? ranked.slice(page.offset, page.offset + page.limit) : ranked;
  const levels = await levelsFor(shown.map((s) => s.row.user_id));
  const posts = shown.map(({ row: r, score, total }) => {
    const weight = r.up_w + r.dn_w;
    return {
      id: r.id,
      ssid: r.ssid,
      security: r.security,
      password: decryptPassword(r.password_enc),
      // The login username is shown only with the password.
      usesUsername: !!r.username_enc,
      username: r.username_enc ? decryptPassword(r.username_enc) : null,
      address: r.address,
      createdAt: r.created_at,
      changedAt: r.changed_at,
      // The last time someone other than the author said it works.
      confirmedAt: r.confirmed_at,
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
      total,
      confidence: weight > 0 ? r.up_w / weight : null,
      // How many people have saved this password (the count only, never who).
      bookmarks: r.bookmark_count,
      score,
      myVote: r.my_vote,
    };
  });
  return { posts, total: rows.length };
}

// ?limit= and ?offset= for a list of posts. Without a limit the whole list is returned: older app versions
// have no "Show more" button and expect everything at once.
export const MAX_PAGE = 50;
export function pageFrom(query) {
  const limit = Number(query.limit);
  if (!Number.isInteger(limit) || limit < 1) return null;
  const offset = Number(query.offset);
  return { limit: Math.min(limit, MAX_PAGE), offset: Number.isInteger(offset) && offset > 0 ? offset : 0 };
}

// "rating" sort: Wilson score (time-decayed), then raw thumbs up, then total voters.
// "bookmarks" sort: most bookmarks first, ties go to the "rating" order.
export function sortPosts(posts, sort) {
  const byRating = (a, b) => b.score - a.score || b.up - a.up || b.total - a.total || new Date(b.createdAt) - new Date(a.createdAt);
  if (sort === 'bookmarks') {
    return [...posts].sort((a, b) => b.bookmarks - a.bookmarks || byRating(a, b));
  }
  if (sort === 'rating') {
    return [...posts].sort(byRating);
  }
  return posts;
}

// The network details of a share or an edit, checked. Older app versions send no `security`; that means 'wpa',
// with the optional username switch they already have.
const SECURITY = ['wpa', 'open', 'portal', 'enterprise'];
export function networkFrom(body) {
  const ssid = String(body.ssid || '').trim();
  const security = body.security === undefined ? 'wpa' : String(body.security);
  if (ssid.length < 1 || ssid.length > 32) throw httpError(400, 'SSID must be 1 to 32 characters.');
  if (!SECURITY.includes(security)) throw httpError(400, 'Choose how people connect to this Wi-Fi.');
  if (security === 'open') return { ssid, security, password: '', username: null };
  const password = String(body.password || '');
  if (password.length < 1 || password.length > 128) throw httpError(400, 'Password must be 1 to 128 characters.');
  let username = null;
  if (body.usesUsername === true || security === 'enterprise') {
    username = String(body.username || '').trim();
    if (username.length < 1 || username.length > 64) throw httpError(400, 'Username must be 1 to 64 characters.');
  }
  return { ssid, security, password, username };
}
