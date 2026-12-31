// SQL fragments used by several queries.

// SQL test: the user id in `col` is not banned. Votes, bookmarks, address suggestions and reports of banned
// users count for nobody else. Their own view is handled where a viewer id is available.
export const notBanned = (col) => `NOT EXISTS (SELECT 1 FROM users nb WHERE nb.id = ${col} AND nb.banned_at IS NOT NULL)`;

// Names of a location's region, as correlated subqueries (no joins, so grouped queries stay simple).
export const REGION_NAMES = (l) => `(SELECT name FROM geo_cities WHERE id = ${l}.city_id) AS city,
  (SELECT name FROM geo_states WHERE id = ${l}.state_id) AS state,
  (SELECT name FROM geo_countries WHERE id = ${l}.country_id) AS country`;

// Optional ?countryId= &stateId= &cityId= filter for location lists. Appends to params.
export function regionFilterSql(query, params, alias = 'l') {
  const parts = [];
  const pick = (key, col) => {
    const n = Number(query[key]);
    if (Number.isInteger(n) && n > 0) {
      params.push(n);
      parts.push(`${alias}.${col} = $${params.length}`);
    }
  };
  pick('countryId', 'country_id');
  pick('stateId', 'state_id');
  pick('cityId', 'city_id');
  return parts.length ? ` AND ${parts.join(' AND ')}` : '';
}

// The post's author and whether the author is banned (used to refuse actions on hidden posts).
export const POST_AUTHOR_SQL = 'SELECT p.user_id, (u.banned_at IS NOT NULL) AS author_banned FROM posts p JOIN users u ON u.id = p.user_id WHERE p.id = $1';

// A location is listed only when someone other than a banned user has shared a password there.
export const VISIBLE_POST = (loc) => `EXISTS (SELECT 1 FROM posts vp WHERE vp.location_id = ${loc}.id AND ${notBanned('vp.user_id')})`;

// Suggestions and agreements of banned users are left out.
export const TOP_ADDRESS = (loc) => `(SELECT a.address FROM location_addresses a
  LEFT JOIN location_address_votes av ON av.address_id = a.id AND ${notBanned('av.user_id')}
  WHERE a.location_id = ${loc}.id AND ${notBanned('a.user_id')}
  GROUP BY a.id, a.address, a.created_at
  ORDER BY COUNT(av.address_id) DESC, a.created_at ASC LIMIT 1)`;
