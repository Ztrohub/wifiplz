import crypto from 'node:crypto';
import { pool } from './db.js';

// ---------- Password encryption (Wi-Fi passwords must be readable, so they are encrypted, not hashed) ----------
const KEY = crypto
  .createHash('sha256')
  .update(process.env.APP_SECRET || 'dev-only-secret-change-me')
  .digest();

export function encryptPassword(plain) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv, tag, enc].map((b) => b.toString('base64')).join('.');
}

export function decryptPassword(value) {
  const [iv, tag, enc] = value.split('.').map((x) => Buffer.from(x, 'base64'));
  const decipher = crypto.createDecipheriv('aes-256-gcm', KEY, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
}

// ---------- Location names ----------
// Same location + same SSID + same password = duplicate post.
export function dedupeKey(locationId, ssid, password) {
  return crypto.createHmac('sha256', KEY).update([locationId, ssid, password].join('\n')).digest('hex');
}

export function normalizeName(name) {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

function bigrams(s) {
  const map = new Map();
  for (let i = 0; i < s.length - 1; i++) {
    const g = s.slice(i, i + 2);
    map.set(g, (map.get(g) || 0) + 1);
  }
  return map;
}

// Dice coefficient on character bigrams: 1 = identical, 0 = nothing in common.
export function similarity(a, b) {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const ba = bigrams(a);
  const bb = bigrams(b);
  let overlap = 0;
  for (const [g, count] of ba) overlap += Math.min(count, bb.get(g) || 0);
  return (2 * overlap) / (a.length - 1 + (b.length - 1));
}

// ---------- Voting score ----------
// Votes are time-decayed (half-life 14 days), so a password that was changed
// stops being propped up by old votes. The score is the lower bound of the
// Wilson 95% confidence interval of the thumbs-up ratio:
//   - 1 thumbs up and 0 thumbs down  -> ~0.21 (not enough evidence to win)
//   - 10 up / 0 down                 -> ~0.72
//   - 40 up / 60 down                -> ~0.30 (clearly bad)
// Posts are ranked by this score, then by raw thumbs up, then by total voters.
export const HALF_LIFE_DAYS = 14;

export function wilsonLowerBound(positive, total) {
  if (total <= 0) return 0;
  const z = 1.96;
  const p = positive / total;
  const n = total;
  const z2 = z * z;
  return (
    (p + z2 / (2 * n) - z * Math.sqrt((p * (1 - p) + z2 / (4 * n)) / n)) / (1 + z2 / n)
  );
}

// ---------- Levels ----------
// level = floor(sqrt(exp / 50)) + 1 -> level 2 at 50 EXP, level 3 at 200, level 5 at 800 ...
export function levelFromExp(exp) {
  return Math.floor(Math.sqrt(exp / 50)) + 1;
}

export function levelProgress(exp) {
  const level = levelFromExp(exp);
  const base = 50 * (level - 1) ** 2;
  const next = 50 * level ** 2;
  return { level, current: exp - base, needed: next - base, pct: Math.min(1, (exp - base) / (next - base)) };
}

// ---------- Achievements ----------
export const ACHIEVEMENTS = [
  { code: 'first_post', name: 'First Share', icon: '📶', desc: 'Share your first Wi-Fi password', exp: 20, test: (s) => s.posts >= 1 },
  { code: 'posts_5', name: 'Good Neighbor', icon: '🏘️', desc: 'Share 5 Wi-Fi passwords', exp: 50, test: (s) => s.posts >= 5 },
  { code: 'posts_25', name: 'Wi-Fi Philanthropist', icon: '🦸', desc: 'Share 25 Wi-Fi passwords', exp: 150, test: (s) => s.posts >= 25 },
  { code: 'first_vote', name: 'First Verdict', icon: '👍', desc: 'Vote on a password for the first time', exp: 10, test: (s) => s.votes >= 1 },
  { code: 'votes_25', name: 'Critic', icon: '🧐', desc: 'Cast 25 votes', exp: 60, test: (s) => s.votes >= 25 },
  { code: 'post_10_votes', name: 'Popular Post', icon: '🔥', desc: 'One of your posts got 10 votes', exp: 40, test: (s) => s.maxVotes >= 10 },
  { code: 'post_10_up', name: 'Five-Star Password', icon: '⭐', desc: 'One of your posts got 10 thumbs up', exp: 80, test: (s) => s.maxUp >= 10 },
  { code: 'useful_3', name: 'Trusted Source', icon: '🛡️', desc: 'Have 3 posts that users confirmed as working', exp: 100, test: (s) => s.useful >= 3 },
  { code: 'google_login', name: 'Signed In', icon: '🔐', desc: 'Sign in with Google to keep your history', exp: 15, test: (s) => s.isGoogle },
];

// Load stats for many users in one query.
export async function statsFor(userIds) {
  if (!userIds.length) return new Map();
  const { rows } = await pool.query(
    `WITH pp AS (
       SELECT p.user_id, p.id,
              COUNT(v.id) FILTER (WHERE v.value = 1)::int  AS up,
              COUNT(v.id) FILTER (WHERE v.value = -1)::int AS dn,
              COUNT(v.id)::int AS total
       FROM posts p
       LEFT JOIN votes v ON v.post_id = p.id
         AND NOT EXISTS (SELECT 1 FROM users nb WHERE nb.id = v.user_id AND nb.banned_at IS NOT NULL)
       WHERE p.user_id = ANY($1::uuid[])
       GROUP BY p.user_id, p.id
     )
     SELECT u.id, u.auth_type,
       (SELECT COUNT(*) FROM posts p WHERE p.user_id = u.id)::int AS posts,
       (SELECT COUNT(*) FROM votes v WHERE v.user_id = u.id AND v.device_id NOT LIKE 'author:%')::int AS votes,
       (SELECT COUNT(*) FROM pp WHERE pp.user_id = u.id AND pp.up >= 3 AND pp.up > pp.dn)::int AS useful,
       COALESCE((SELECT MAX(total) FROM pp WHERE pp.user_id = u.id), 0)::int AS max_votes,
       COALESCE((SELECT MAX(up) FROM pp WHERE pp.user_id = u.id), 0)::int AS max_up,
       COALESCE((SELECT array_agg(ua.code) FROM user_achievements ua WHERE ua.user_id = u.id), '{}') AS achievements
     FROM users u WHERE u.id = ANY($1::uuid[])`,
    [userIds]
  );
  const map = new Map();
  for (const r of rows) {
    map.set(r.id, {
      isGoogle: r.auth_type === 'google',
      posts: r.posts,
      votes: r.votes,
      useful: r.useful,
      maxVotes: r.max_votes,
      maxUp: r.max_up,
      achievements: r.achievements,
    });
  }
  return map;
}

export function expFromStats(s, achievementCodes) {
  const achievementExp = ACHIEVEMENTS.filter((a) => achievementCodes.includes(a.code)).reduce((sum, a) => sum + a.exp, 0);
  return s.posts * 10 + s.votes * 2 + s.useful * 30 + achievementExp;
}

// Unlock any achievement the user now qualifies for. Returns the newly unlocked ones.
export async function unlockAchievements(userId) {
  const stats = (await statsFor([userId])).get(userId);
  if (!stats) return [];
  const newly = [];
  for (const def of ACHIEVEMENTS) {
    if (stats.achievements.includes(def.code) || !def.test(stats)) continue;
    const { rowCount } = await pool.query(
      'INSERT INTO user_achievements (user_id, code) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [userId, def.code]
    );
    if (rowCount) newly.push({ code: def.code, name: def.name, icon: def.icon, desc: def.desc, exp: def.exp });
  }
  return newly;
}

// Re-check every achievement of a user against current stats: earn the ones now qualified and remove the ones
// that no longer qualify (used after a ban, when votes from the banned user stop counting).
// Returns the removed codes.
export async function recheckAchievements(userId) {
  const stats = (await statsFor([userId])).get(userId);
  if (!stats) return [];
  const removed = [];
  for (const def of ACHIEVEMENTS) {
    const owned = stats.achievements.includes(def.code);
    const qualifies = def.test(stats);
    if (owned && !qualifies) {
      await pool.query('DELETE FROM user_achievements WHERE user_id = $1 AND code = $2', [userId, def.code]);
      removed.push(def.code);
    } else if (!owned && qualifies) {
      await pool.query('INSERT INTO user_achievements (user_id, code) VALUES ($1, $2) ON CONFLICT DO NOTHING', [userId, def.code]);
    }
  }
  return removed;
}

// ---------- Guest names ----------
const ADJECTIVES = ['Sleepy', 'Turbo', 'Pixel', 'Cosmic', 'Lucky', 'Neon', 'Ninja', 'Mighty', 'Chill', 'Sneaky', 'Shiny', 'Brave', 'Groovy', 'Retro', 'Hyper', 'Mellow'];
const ANIMALS = ['Panda', 'Fox', 'Otter', 'Dragon', 'Koala', 'Falcon', 'Tiger', 'Penguin', 'Wolf', 'Hamster', 'Narwhal', 'Owl', 'Gecko', 'Raccoon', 'Lynx', 'Capybara'];

export function randomGuestName() {
  const pick = (arr) => arr[crypto.randomInt(arr.length)];
  return `${pick(ADJECTIVES)}${pick(ANIMALS)}${crypto.randomInt(10, 100)}`;
}
