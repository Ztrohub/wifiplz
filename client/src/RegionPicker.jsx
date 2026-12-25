import { useEffect, useState } from 'react';
import { api } from './api.js';

// Country list is the same for everyone, so it is fetched once.
let countriesPromise = null;
const loadCountries = () => {
  if (!countriesPromise) {
    countriesPromise = api('/geo/countries', { auth: false }).then((d) => d.countries);
    countriesPromise.catch(() => {
      countriesPromise = null;
    });
  }
  return countriesPromise;
};

const toId = (v) => (v ? Number(v) : null);

// Country → state/province → city. Each level is only shown when the level above is chosen,
// and states/cities are only shown when the chosen country/state has any.
// allowAny: the empty option means "no filter" (used by the Home search filter).
export default function RegionPicker({ value = {}, onChange, allowAny = false, disabled = false }) {
  const [countries, setCountries] = useState([]);
  const [states, setStates] = useState([]);
  const [cities, setCities] = useState([]);

  useEffect(() => {
    loadCountries().then(setCountries).catch(() => setCountries([]));
  }, []);

  useEffect(() => {
    if (!value.countryId) return setStates([]);
    let live = true;
    api(`/geo/countries/${value.countryId}/states`, { auth: false })
      .then((d) => live && setStates(d.states))
      .catch(() => live && setStates([]));
    return () => {
      live = false;
    };
  }, [value.countryId]);

  useEffect(() => {
    if (!value.stateId) return setCities([]);
    let live = true;
    api(`/geo/states/${value.stateId}/cities`, { auth: false })
      .then((d) => live && setCities(d.cities))
      .catch(() => live && setCities([]));
    return () => {
      live = false;
    };
  }, [value.stateId]);

  // Passes ids and names, so a caller can show the chosen region without fetching it again.
  const emit = (patch) => {
    const next = { countryId: value.countryId || null, stateId: value.stateId || null, cityId: value.cityId || null, ...patch };
    onChange(withNames(next));
  };
  const withNames = (ids) => ({
    ...ids,
    country: countries.find((c) => c.id === ids.countryId)?.name || null,
    state: states.find((s) => s.id === ids.stateId)?.name || null,
    city: cities.find((c) => c.id === ids.cityId)?.name || null,
  });

  return (
    <div className="region-picker">
      <label className="field">
        <span>Country</span>
        <select
          value={value.countryId || ''}
          disabled={disabled}
          onChange={(e) => onChange(withNames({ countryId: toId(e.target.value), stateId: null, cityId: null }))}
        >
          <option value="">{allowAny ? 'Any country' : 'Choose a country'}</option>
          {countries.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
      </label>

      {states.length > 0 && (
        <label className="field">
          <span>State / province</span>
          <select
            value={value.stateId || ''}
            disabled={disabled}
            onChange={(e) => emit({ stateId: toId(e.target.value), cityId: null })}
          >
            <option value="">{allowAny ? 'Any state / province' : 'Choose a state / province'}</option>
            {states.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </label>
      )}

      {value.stateId && cities.length > 0 && (
        <label className="field">
          <span>City</span>
          <select value={value.cityId || ''} disabled={disabled} onChange={(e) => emit({ cityId: toId(e.target.value) })}>
            <option value="">{allowAny ? 'Any city' : 'Choose a city'}</option>
            {cities.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}

// "City, State, Country" from a region object with names (as the API returns it).
export function regionText(region) {
  if (!region) return '';
  return [region.city, region.state, region.country].filter(Boolean).join(', ');
}
