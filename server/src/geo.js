import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Imports the country / state / city reference data once, when the tables are empty.
export async function importGeoIfEmpty(pool) {
  const { rows } = await pool.query('SELECT COUNT(*)::int AS n FROM geo_countries');
  if (rows[0].n > 0) return;
  const here = path.dirname(fileURLToPath(import.meta.url));
  const geo = JSON.parse(fs.readFileSync(path.join(here, 'data', 'geo.json'), 'utf8'));
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      'INSERT INTO geo_countries (id, iso2, name) SELECT * FROM UNNEST($1::int[], $2::text[], $3::text[])',
      [geo.countries.map((r) => r[0]), geo.countries.map((r) => r[1]), geo.countries.map((r) => r[2])]
    );
    await client.query(
      'INSERT INTO geo_states (id, country_id, name) SELECT * FROM UNNEST($1::int[], $2::int[], $3::text[])',
      [geo.states.map((r) => r[0]), geo.states.map((r) => r[1]), geo.states.map((r) => r[2])]
    );
    for (let i = 0; i < geo.cities.length; i += 10000) {
      const chunk = geo.cities.slice(i, i + 10000);
      await client.query(
        'INSERT INTO geo_cities (id, state_id, country_id, name) SELECT * FROM UNNEST($1::int[], $2::int[], $3::int[], $4::text[])',
        [chunk.map((r) => r[0]), chunk.map((r) => r[1]), chunk.map((r) => r[2]), chunk.map((r) => r[3])]
      );
    }
    await client.query('COMMIT');
    console.log(`Imported geo data: ${geo.countries.length} countries, ${geo.states.length} states, ${geo.cities.length} cities`);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
