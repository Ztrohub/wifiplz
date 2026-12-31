// Country, state and city lists, and the nearest city to a GPS point.
import { Router } from 'express';
import { publicCache, CACHE_GEO, wrap } from '../http.js';
import { pool } from '../db.js';

const router = Router();

router.get(
  '/geo/countries',
  publicCache(CACHE_GEO),
  wrap(async (_req, res) => {
    const { rows } = await pool.query('SELECT id, name, iso2 FROM geo_countries ORDER BY name');
    res.json({ countries: rows });
  })
);

router.get(
  '/geo/countries/:id/states',
  publicCache(CACHE_GEO),
  wrap(async (req, res) => {
    const { rows } = await pool.query('SELECT id, name FROM geo_states WHERE country_id = $1 ORDER BY name', [Number(req.params.id) || 0]);
    res.json({ states: rows });
  })
);

router.get(
  '/geo/states/:id/cities',
  publicCache(CACHE_GEO),
  wrap(async (req, res) => {
    const { rows } = await pool.query('SELECT id, name FROM geo_cities WHERE state_id = $1 ORDER BY name', [Number(req.params.id) || 0]);
    res.json({ cities: rows });
  })
);

// Nearest city to a GPS point (used by the Android app's "use my location" button).
// The coordinates are used for this one lookup only: they are not stored and not logged.
let cityList = null;
async function loadCityList() {
  if (!cityList) {
    const { readFile } = await import('fs/promises');
    const json = JSON.parse(await readFile(new URL('../data/city-coords.json', import.meta.url), 'utf8'));
    cityList = Object.entries(json).map(([id, [lat, lng]]) => ({ id: Number(id), lat, lng }));
  }
  return cityList;
}

function distanceKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLng = (lng2 - lng1) * toRad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

router.get(
  '/geo/nearest',
  wrap(async (req, res) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      return res.status(400).json({ error: 'Invalid location.' });
    }
    const cities = await loadCityList();
    let best = null;
    let bestKm = Infinity;
    for (const c of cities) {
      const d = distanceKm(lat, lng, c.lat, c.lng);
      if (d < bestKm) {
        bestKm = d;
        best = c;
      }
    }
    if (!best) return res.status(404).json({ error: 'No city found near this location.' });
    const { rows } = await pool.query(
      `SELECT c.id AS "cityId", c.name AS city, s.id AS "stateId", s.name AS state,
              co.id AS "countryId", co.name AS country
       FROM geo_cities c
       JOIN geo_states s ON s.id = c.state_id
       JOIN geo_countries co ON co.id = c.country_id
       WHERE c.id = $1`,
      [best.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'No city found near this location.' });
    res.json({ region: rows[0], distanceKm: Math.round(bestKm) });
  })
);

export default router;
