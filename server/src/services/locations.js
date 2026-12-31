// Locations: regions, labels and shared addresses.
import { httpError } from '../http.js';
import { notBanned, REGION_NAMES } from '../sql.js';
import { normalizeName } from '../lib.js';
import { pool } from '../db.js';

// Checks a { countryId, stateId, cityId } choice against the reference data. Each level must belong to the one above.
export async function resolveRegion(input) {
  const none = { countryId: null, stateId: null, cityId: null };
  if (!input || !input.countryId) return none;
  const countryId = Number(input.countryId);
  const stateId = input.stateId ? Number(input.stateId) : null;
  const cityId = input.cityId ? Number(input.cityId) : null;
  if (!Number.isInteger(countryId) || countryId <= 0) throw httpError(400, 'Choose a valid country.');
  if (!(await pool.query('SELECT 1 FROM geo_countries WHERE id = $1', [countryId])).rowCount) throw httpError(400, 'Choose a valid country.');
  if (stateId !== null) {
    if (!Number.isInteger(stateId) || !(await pool.query('SELECT 1 FROM geo_states WHERE id = $1 AND country_id = $2', [stateId, countryId])).rowCount) {
      throw httpError(400, 'Choose a valid state or province.');
    }
  }
  if (cityId !== null) {
    if (stateId === null) throw httpError(400, 'Choose a state or province before a city.');
    if (!Number.isInteger(cityId) || !(await pool.query('SELECT 1 FROM geo_cities WHERE id = $1 AND state_id = $2', [cityId, stateId])).rowCount) {
      throw httpError(400, 'Choose a valid city.');
    }
  }
  return { countryId, stateId, cityId };
}

// Location labels (shown with an icon on lists and the location page):
//  - "new":      the location was added in the last LABEL_RULES.newDays days
//  - "changing": at least LABEL_RULES.changingPosts passwords were shared in the last LABEL_RULES.changingDays days
//  - "stable":   the newest password is at least LABEL_RULES.stableDays days old AND its votes are net positive
// A location gets at most one label; the first matching rule above wins (new > changing > stable).
export const LABEL_RULES = { newDays: 7, changingPosts: 3, changingDays: 30, stableDays: 90 };

// Adds a `labels` array to each row that has an `id` (a location).
export async function attachLabels(rows) {
  if (!rows.length) return rows;
  const { rows: stats } = await pool.query(
    `SELECT l.id,
            (l.created_at > now() - make_interval(days => $2)) AS is_new,
            (SELECT COUNT(*) FROM posts p WHERE p.location_id = l.id AND ${notBanned('p.user_id')} AND COALESCE(p.changed_at, p.created_at) > now() - make_interval(days => $3))::int AS recent,
            (SELECT MAX(COALESCE(p.changed_at, p.created_at)) FROM posts p WHERE p.location_id = l.id AND ${notBanned('p.user_id')}) AS last_post,
            (SELECT COALESCE(SUM(v.value), 0) FROM votes v WHERE v.post_id = (
               SELECT p.id FROM posts p WHERE p.location_id = l.id AND ${notBanned('p.user_id')} ORDER BY COALESCE(p.changed_at, p.created_at) DESC LIMIT 1)
               AND ${notBanned('v.user_id')})::int AS newest_net
     FROM locations l WHERE l.id = ANY($1::uuid[])`,
    [rows.map((r) => r.id), LABEL_RULES.newDays, LABEL_RULES.changingDays]
  );
  const byId = new Map(stats.map((s) => [s.id, s]));
  const stableBefore = Date.now() - LABEL_RULES.stableDays * 86400000;
  for (const r of rows) {
    const s = byId.get(r.id);
    // One label per location, by priority: new, then changing, then stable.
    let label = null;
    if (s) {
      if (s.is_new) label = 'new';
      else if (s.recent >= LABEL_RULES.changingPosts) label = 'changing';
      // Stable: the newest password is old enough AND its votes are net positive (still working for people).
      else if (s.last_post && new Date(s.last_post).getTime() <= stableBefore && s.newest_net > 0) label = 'stable';
    }
    r.labels = label ? [label] : [];
  }
  return rows;
}

// A banned user still sees their own suggestions (viewerId), so their client looks normal; nobody else does.
export async function listAddresses(locationId, deviceId, viewerId = null) {
  const { rows } = await pool.query(
    `SELECT a.id, a.address, a.country_id, a.state_id, a.city_id, ${REGION_NAMES('a')},
            COUNT(v.address_id)::int AS votes,
            COALESCE(BOOL_OR(v.device_id = $2 OR v.user_id = $3), false) AS mine
     FROM location_addresses a
     LEFT JOIN location_address_votes v ON v.address_id = a.id AND (${notBanned('v.user_id')} OR v.user_id = $3)
     WHERE a.location_id = $1 AND (${notBanned('a.user_id')} OR a.user_id = $3)
     GROUP BY a.id, a.address, a.created_at
     ORDER BY votes DESC, a.created_at ASC`,
    [locationId, deviceId || '', viewerId]
  );
  return rows.map((r) => ({
    id: r.id,
    address: r.address,
    votes: r.votes,
    mine: r.mine,
    region: { countryId: r.country_id, stateId: r.state_id, cityId: r.city_id, country: r.country, state: r.state, city: r.city },
  }));
}

// Adds a suggested address. Returns false when the same address (ignoring case/spacing) already exists.
// Each user may suggest one address per location. The suggester's device automatically agrees with it,
// moving any earlier agreement that device had at this location.
// Returns 'added' | 'duplicate' | 'limit'.
// A suggestion is an address plus a region (region may be empty). Same address with another region is a different suggestion.
export async function addAddressSuggestion(locationId, address, userId, deviceId, region = null) {
  const already = await pool.query(
    'SELECT 1 FROM location_addresses WHERE location_id = $1 AND user_id = $2 LIMIT 1',
    [locationId, userId]
  );
  if (already.rowCount) return 'limit';
  const regionIds = [region?.countryId || null, region?.stateId || null, region?.cityId || null];
  let row = (
    await pool.query(
      `INSERT INTO location_addresses (location_id, address, normalized, user_id, country_id, state_id, city_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING RETURNING id`,
      [locationId, address, normalizeName(address), userId, ...regionIds]
    )
  ).rows[0];
  if (!row) {
    // The same suggestion may have been made by a banned user. It must not block this one, so it is taken over.
    const hidden = (
      await pool.query(
        `SELECT a.id FROM location_addresses a
         WHERE a.location_id = $1 AND a.normalized = $2
           AND COALESCE(a.country_id, 0) = COALESCE($3::int, 0) AND COALESCE(a.state_id, 0) = COALESCE($4::int, 0)
           AND COALESCE(a.city_id, 0) = COALESCE($5::int, 0)
           AND EXISTS (SELECT 1 FROM users nb WHERE nb.id = a.user_id AND nb.banned_at IS NOT NULL)`,
        [locationId, normalizeName(address), ...regionIds]
      )
    ).rows[0];
    if (!hidden) return 'duplicate';
    await pool.query('UPDATE location_addresses SET user_id = $2 WHERE id = $1', [hidden.id, userId]);
    row = hidden;
  }
  await pool.query(
    `DELETE FROM location_address_votes v USING location_addresses a
     WHERE v.address_id = a.id AND a.location_id = $1 AND (v.device_id = $2 OR v.user_id = $3)`,
    [locationId, deviceId, userId]
  );
  await pool.query(
    `INSERT INTO location_address_votes (address_id, device_id, user_id) VALUES ($1, $2, $3)`,
    [row.id, deviceId, userId]
  );
  await syncLocationRegion(locationId);
  return 'added';
}

// The location's region follows its top-voted address suggestion (the same one shown as the address).
// A top suggestion without a region leaves the location's region as it is.
export async function syncLocationRegion(locationId) {
  const { rows } = await pool.query(
    `SELECT a.country_id, a.state_id, a.city_id FROM location_addresses a
     LEFT JOIN location_address_votes av ON av.address_id = a.id AND ${notBanned('av.user_id')}
     WHERE a.location_id = $1 AND ${notBanned('a.user_id')}
     GROUP BY a.id, a.country_id, a.state_id, a.city_id, a.created_at
     ORDER BY COUNT(av.address_id) DESC, a.created_at ASC LIMIT 1`,
    [locationId]
  );
  const top = rows[0];
  if (!top || !top.country_id) return;
  await moveLocation(locationId, top.country_id, top.state_id, top.city_id);
}

// Sets a location's region. When another location already has this name there, the region stays as it is.
export async function moveLocation(locationId, countryId, stateId, cityId, onlyWhenEmpty = false) {
  try {
    await pool.query(
      `UPDATE locations SET country_id = $2, state_id = $3, city_id = $4 WHERE id = $1${onlyWhenEmpty ? ' AND country_id IS NULL' : ''}`,
      [locationId, countryId, stateId, cityId]
    );
  } catch (err) {
    if (err.code !== '23505') throw err;
  }
}

// Finds the location with this name in this region, or adds it.
// A taken-down location blocks its name in its own region and in every region that contains it or lies inside it,
// so it cannot come back by leaving out the city.
export async function findOrCreateLocation(name, region, userId) {
  const normalized = normalizeName(name);
  const ids = [region.countryId, region.stateId, region.cityId];
  const down = await pool.query(
    `SELECT 1 FROM locations WHERE normalized_name = $1 AND taken_down_at IS NOT NULL
       AND (country_id IS NULL OR country_id = $2)
       AND (state_id IS NULL OR $3::int IS NULL OR state_id = $3)
       AND (city_id IS NULL OR $4::int IS NULL OR city_id = $4) LIMIT 1`,
    [normalized, ...ids]
  );
  if (down.rowCount) throw httpError(403, TAKEN_DOWN);
  // Old locations without a region take the region given here, as long as the name is still free there.
  const old = (await pool.query('SELECT id FROM locations WHERE normalized_name = $1 AND country_id IS NULL', [normalized])).rows[0];
  if (old) await moveLocation(old.id, ...ids, true);
  return (
    await pool.query(
      `INSERT INTO locations (name, normalized_name, created_by, country_id, state_id, city_id) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (normalized_name, COALESCE(country_id, 0), COALESCE(state_id, 0), COALESCE(city_id, 0))
         DO UPDATE SET name = locations.name
       RETURNING id, name, taken_down_at`,
      [name, normalized, userId, ...ids]
    )
  ).rows[0];
}

export const TAKEN_DOWN = "This location was taken down at the owner's request. New passwords cannot be added.";
