// Player profiles, admin checks and bans.
import { wrap, httpError, auth } from '../http.js';
import { REGION_NAMES } from '../sql.js';
import { levelProgress, ACHIEVEMENTS, statsFor, expFromStats, recheckAchievements } from '../lib.js';
import { pool } from '../db.js';

// Ban a user (a ban cannot be lifted). Effects:
//  - the duplicate-check key of the user's passwords is cleared, so their hidden posts cannot block others;
//  - the authors of posts the banned user voted on lose the votes' effect, so their achievements are re-checked.
export async function banUser(userId) {
  await pool.query('UPDATE users SET banned_at = COALESCE(banned_at, now()) WHERE id = $1', [userId]);
  await pool.query('UPDATE posts SET dedupe_key = NULL WHERE user_id = $1', [userId]);
  const { rows } = await pool.query(
    'SELECT DISTINCT p.user_id FROM votes v JOIN posts p ON p.id = v.post_id WHERE v.user_id = $1 AND p.user_id <> $1',
    [userId]
  );
  for (const r of rows) await recheckAchievements(r.user_id);
}

// ---------- Profiles ----------
export async function buildProfile(userId) {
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

export async function levelsFor(userIds) {
  const stats = await statsFor([...new Set(userIds)]);
  const levels = new Map();
  for (const [id, s] of stats) levels.set(id, levelProgress(expFromStats(s, s.achievements)).level);
  return levels;
}

// Admins are Google accounts with a verified email listed in ADMIN_EMAILS (comma-separated).
export const adminEmails = () => (process.env.ADMIN_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);

export async function isAdminUser(userId) {
  if (!userId) return false;
  const { rows } = await pool.query('SELECT email, auth_type FROM users WHERE id = $1', [userId]);
  const u = rows[0];
  return !!u && u.auth_type === 'google' && !!u.email && adminEmails().includes(u.email.toLowerCase());
}

// Requires a signed-in admin.
export const requireAdmin = [
  auth(true),
  wrap(async (req, _res, next) => {
    if (!(await isAdminUser(req.userId))) throw httpError(403, 'Admins only.');
    next();
  }),
];
