import pg from 'pg';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: false } : undefined,
});

export async function initDb() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const sql = fs.readFileSync(path.join(here, 'schema.sql'), 'utf8');
  await pool.query(sql);
  await backfillDedupeKeys();
  const { importGeoIfEmpty } = await import('./geo.js');
  await importGeoIfEmpty(pool);
}

// Posts created before the duplicate check have no dedupe_key. Fill them in once, skipping
// rows that would collide with an earlier identical post (those are left as they are).
async function backfillDedupeKeys() {
  const { rows } = await pool.query(
    `SELECT id, location_id, ssid, password_enc FROM posts p
     WHERE dedupe_key IS NULL
       AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = p.user_id AND u.banned_at IS NOT NULL)
     ORDER BY created_at`
  );
  if (!rows.length) return;
  const { dedupeKey, decryptPassword } = await import('./lib.js');
  for (const r of rows) {
    try {
      await pool.query('UPDATE posts SET dedupe_key = $2 WHERE id = $1', [
        r.id,
        dedupeKey(r.location_id, r.ssid, decryptPassword(r.password_enc)),
      ]);
    } catch (err) {
      if (err.code !== '23505') throw err;
    }
  }
}
