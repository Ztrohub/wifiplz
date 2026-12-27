import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, TURNSTILE_SITE_KEY } from '../api.js';
import { useAuth, useToast } from '../state.jsx';
import RegionPicker, { regionText } from '../RegionPicker.jsx';

const idsOf = (r) => ({ countryId: r?.countryId || null, stateId: r?.stateId || null, cityId: r?.cityId || null });
// Location suggestions only come from the region chosen above the name field (no region = all regions).
const regionQuery = (r) => {
  const qs = new URLSearchParams();
  if (r?.countryId) qs.set('countryId', r.countryId);
  if (r?.stateId) qs.set('stateId', r.stateId);
  if (r?.cityId) qs.set('cityId', r.cityId);
  const s = qs.toString();
  return s ? `&${s}` : '';
};

export default function NewPost() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { toast, celebrate, burst } = useToast();
  const { refresh, me } = useAuth();

  const [locationName, setLocationName] = useState(params.get('name') || '');
  const [locationId, setLocationId] = useState(params.get('location') || null);
  const [address, setAddress] = useState('');
  const [editingAddress, setEditingAddress] = useState(false);
  // Region: a new location defaults to the sharer's region. An existing location shows its own region.
  const [region, setRegion] = useState(() => idsOf(me?.user.region));
  const [locationRegionLabel, setLocationRegionLabel] = useState('');
  const [savedRegion, setSavedRegion] = useState(null); // region the location has now (to detect corrections)
  const [ssid, setSsid] = useState('');
  const [password, setPassword] = useState('');
  // Optional login username. Off by default; when on, the username field is required.
  const [usesUsername, setUsesUsername] = useState(false);
  const [username, setUsername] = useState('');
  const [matches, setMatches] = useState([]);
  const [similar, setSimilar] = useState([]);
  const [focused, setFocused] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [shake, setShake] = useState(false);
  const [errors, setErrors] = useState({});
  const formRef = useRef(null);
  const turnstileRef = useRef(null);
  const [turnstileToken, setTurnstileToken] = useState('');
  useEffect(() => {
    if (!TURNSTILE_SITE_KEY) return undefined;
    let widgetId = null;
    const render = () => {
      if (!window.turnstile || !turnstileRef.current || widgetId !== null) return;
      widgetId = window.turnstile.render(turnstileRef.current, {
        sitekey: TURNSTILE_SITE_KEY,
        callback: (token) => setTurnstileToken(token),
        'expired-callback': () => setTurnstileToken(''),
        'error-callback': () => setTurnstileToken(''),
      });
    };
    if (window.turnstile) {
      render();
    } else {
      let script = document.querySelector('script[data-turnstile]');
      if (!script) {
        script = document.createElement('script');
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async = true;
        script.dataset.turnstile = '1';
        document.head.appendChild(script);
      }
      script.addEventListener('load', render);
    }
    return undefined;
  }, []);

  // Live search of existing locations
  useEffect(() => {
    const q = locationName.trim();
    if (q.length < 2 || locationId) {
      setMatches([]);
      return;
    }
    const t = setTimeout(() => {
      api(`/locations/search?q=${encodeURIComponent(q)}${regionQuery(region)}`).then((d) => setMatches(d.locations)).catch(() => {});
    }, 250);
    return () => clearTimeout(t);
  }, [locationName, locationId, region]);

  // "Did you mean ...?" for a new (not selected) location name
  useEffect(() => {
    const q = locationName.trim();
    if (q.length < 3 || locationId) {
      setSimilar([]);
      return;
    }
    const t = setTimeout(() => {
      api(`/locations/similar?name=${encodeURIComponent(q)}${regionQuery(region)}`).then((d) => setSimilar(d.locations)).catch(() => {});
    }, 350);
    return () => clearTimeout(t);
  }, [locationName, locationId, region]);

  // Load an existing location's address and region (used when opened from a location page or picked from the list)
  const loadLocation = (id) => {
    api(`/locations/${id}`)
      .then((d) => {
        setAddress(d.location.address || '');
        setLocationName(d.location.name);
        setSavedRegion(idsOf(d.location.region));
        setRegion(idsOf(d.location.region));
        setLocationRegionLabel(regionText(d.location.region));
      })
      .catch(() => {});
  };

  // Opened from a location page (?location=…)
  useEffect(() => {
    if (!locationId) return;
    loadLocation(locationId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locationId]);

  const pickLocation = (loc) => {
    setLocationName(loc.name);
    setLocationId(loc.id);
    setAddress(loc.address || '');
    setEditingAddress(false);
    setMatches([]);
    setSimilar([]);
    setErrors((e) => ({ ...e, location: undefined }));
    loadLocation(loc.id);
  };

  const failValidation = (nextErrors, message) => {
    setErrors(nextErrors);
    setShake(true);
    setTimeout(() => setShake(false), 500);
    toast({ type: 'error', title: 'Almost there!', message, icon: '🧩' });
  };

  const submit = async (e) => {
    e.preventDefault();
    const next = {};
    if (locationName.trim().length < 2) next.location = 'Pick or type a location name.';
    if (!ssid.trim()) next.ssid = 'SSID (network name) is required.';
    if (!password) next.password = 'Password is required.';
    if (usesUsername && !username.trim()) next.username = 'Username is required when this Wi-Fi uses one.';
    if (Object.keys(next).length) return failValidation(next, 'Fill in the highlighted fields.');

    if (TURNSTILE_SITE_KEY && !turnstileToken) {
      toast({ type: 'error', title: 'Security check', message: 'Please complete the security check first.' });
      return;
    }
    setSubmitting(true);
    try {
      // Address and region go together: a changed address or region becomes one correction suggestion.
      const res = await api('/posts', {
        method: 'POST',
        body: {
          locationId,
          locationName: locationName.trim(),
          address: address.trim(),
          ssid: ssid.trim(),
          password,
          usesUsername,
          username: usesUsername ? username.trim() : '',
          region: region.countryId ? region : null,
          turnstileToken,
        },
      });
      toast({ type: 'success', title: 'Password shared!', message: `+10 EXP for posting. Thanks for sharing at ${res.locationName}.`, icon: '🎉' });
      burst();
      celebrate(res.newAchievements);
      refresh().catch(() => {});
      setTimeout(() => navigate(`/location/${res.locationId}`), 900);
    } catch (err) {
      toast({ type: 'error', title: 'Could not post', message: err.message, icon: '⚠️' });
      // The check token can only be used once: clear it and reset the widget so the person completes it again.
      setTurnstileToken('');
      if (window.turnstile && turnstileRef.current) {
        try { window.turnstile.reset(turnstileRef.current); } catch { /* widget not ready */ }
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="page newpost">
      <h1 className="page-title">Share a Wi-Fi password</h1>
      <p className="muted">Help people get online. Every post earns EXP and can unlock achievements.</p>

      <form ref={formRef} className={`card form ${shake ? 'shake' : ''}`} onSubmit={submit} noValidate>
        <div className="field">
          <span>Region {!locationId && <em className="muted">(defaults to your region)</em>}</span>
          {locationId && !editingAddress && locationRegionLabel ? (
            <p className="small region-line">📍 {locationRegionLabel}</p>
          ) : (
            <RegionPicker value={region} onChange={setRegion} />
          )}
          {locationId && !editingAddress && !locationRegionLabel && (
            <small className="muted">This location has no region yet. Choose one; it is saved with your post.</small>
          )}
        </div>

        <label className="field">
          <span>Location name</span>
          <div className="input-wrap">
            <input
              value={locationName}
              placeholder="e.g. Eiffel Tower Cafe"
              onChange={(e) => {
                setLocationName(e.target.value);
                setLocationId(null);
                setEditingAddress(false);
                setSavedRegion(null);
                setLocationRegionLabel('');
                setRegion(idsOf(me?.user.region));
                setErrors((x) => ({ ...x, location: undefined }));
              }}
              onFocus={() => setFocused(true)}
              onBlur={() => setTimeout(() => setFocused(false), 150)}
              className={errors.location ? 'invalid' : ''}
              autoComplete="off"
            />
            {locationId && <span className="chip ok pop-in">✓ Existing location</span>}
            {!locationId && locationName.trim().length >= 2 && <span className="chip new pop-in">+ New location</span>}
            {focused && matches.length > 0 && !locationId && (
              <div className="dropdown pop-in">
                {matches.map((m) => (
                  <button type="button" key={m.id} onMouseDown={() => pickLocation(m)}>
                    {m.name} <small className="muted">{m.posts} posts</small>
                  </button>
                ))}
              </div>
            )}
          </div>
          {errors.location && <small className="error">{errors.location}</small>}
          {similar.length > 0 && (
            <div className="did-you-mean pop-in">
              <span>Did you mean </span>
              {similar.map((s, i) => (
                <span key={s.id}>
                  <button type="button" className="link-btn" onClick={() => pickLocation(s)}>{s.name}</button>
                  {i < similar.length - 1 ? ', ' : ''}
                </span>
              ))}
              <span>?</span>
            </div>
          )}
        </label>

        <div className="field">
          <span>Address {!locationId && <em className="muted">(optional)</em>}</span>
          <div className="input-wrap">
            <input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder={locationId && !address ? 'No address yet' : 'Street, city'}
              maxLength={200}
              disabled={!!locationId && !editingAddress}
            />
            {locationId && !editingAddress && (
              <button type="button" className="btn ghost small" onClick={() => setEditingAddress(true)}>
                Correct address
              </button>
            )}
          </div>
          {locationId && (
            <small className="muted">
              {editingAddress
                ? 'Your correction is added as a suggestion for this location. It is shown once more people agree with it than the current address.'
                : 'One address is shared by everyone at this location. Use “Correct address” if it is wrong.'}
            </small>
          )}
        </div>

        <label className="field">
          <span>SSID (network name)</span>
          <input
            value={ssid}
            onChange={(e) => {
              setSsid(e.target.value);
              setErrors((x) => ({ ...x, ssid: undefined }));
            }}
            placeholder="e.g. Eiffel_Guest"
            maxLength={32}
            className={errors.ssid ? 'invalid' : ''}
          />
          {errors.ssid && <small className="error">{errors.ssid}</small>}
        </label>

        <label className="field">
          <span>Wi-Fi password</span>
          <div className="input-wrap">
            <input
              type="text"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setErrors((x) => ({ ...x, password: undefined }));
              }}
              placeholder="Password"
              maxLength={128}
              autoComplete="off"
              className={errors.password ? 'invalid' : ''}
            />
          </div>
          {errors.password && <small className="error">{errors.password}</small>}
        </label>

        <label className="switch-row">
          <input
            type="checkbox"
            role="switch"
            checked={usesUsername}
            onChange={(e) => {
              setUsesUsername(e.target.checked);
              if (!e.target.checked) setErrors((x) => ({ ...x, username: undefined }));
            }}
          />
          <span>
            <strong>This Wi-Fi uses a username to log in</strong>
            <small className="muted">Turn on if people need a username as well as the password.</small>
          </span>
        </label>

        {usesUsername && (
          <label className="field">
            <span>Username</span>
            <input
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                setErrors((x) => ({ ...x, username: undefined }));
              }}
              placeholder="Wi-Fi username"
              maxLength={64}
              autoComplete="off"
              className={errors.username ? 'invalid' : ''}
            />
            {errors.username && <small className="error">{errors.username}</small>}
          </label>
        )}

        {TURNSTILE_SITE_KEY && <div ref={turnstileRef} className="turnstile-box" />}
        {TURNSTILE_SITE_KEY && !turnstileToken && <p className="small muted">Finish the security check above to enable sharing.</p>}
        <button className="btn primary big full" type="submit" disabled={submitting || (!!TURNSTILE_SITE_KEY && !turnstileToken)}>
          {submitting ? 'Posting…' : '🚀 Share password'}
        </button>
      </form>
    </div>
  );
}
