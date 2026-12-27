import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, GOOGLE_CLIENT_ID, isConnectionError } from '../api.js';
import { publicGet, cachedValue } from '../cache.js';
import LocationLabels from '../LocationLabels.jsx';
import { preloadInterstitial, withAd } from '../ads.js';
import { useTermsReady } from '../TermsGate.jsx';
import UseMyLocation from '../UseMyLocation.jsx';
import RegionPicker, { regionText } from '../RegionPicker.jsx';
import { useAuth, useToast } from '../state.jsx';
import { useTour } from '../tour.jsx';
import SavedPostModal from '../SavedPostModal.jsx';
import { Avatar, ConnectionNotice, GoogleSignInButton, LevelBadge, Modal, XPBar, shortAddress, useGoogleLogin } from '../components.jsx';

export default function Home() {
  const { me, ready, refresh: refreshMe } = useAuth();
  const { dialog } = useToast();
  const navigate = useNavigate();
  const googleLogin = useGoogleLogin();

  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null);
  const [popular, setPopular] = useState(null);
  const [popularError, setPopularError] = useState(null);
  const [popularRetry, setPopularRetry] = useState(0);
  const [savedError, setSavedError] = useState(null);
  const [searchError, setSearchError] = useState(null);
  const [loginOpen, setLoginOpen] = useState(false);
  const [saved, setSaved] = useState(null);
  const [openSaved, setOpenSaved] = useState(null);
  const { start: startTour } = useTour();

  // Region filter for search and popular spots. Starts as the profile's region and can be changed here.
  const [filter, setFilter] = useState(null);
  // The profile region already carries names (city/state/country), so use it directly; ids alone show as "All regions".
  const profileRegion = me?.user.region || {};
  const region = filter ?? { countryId: profileRegion.countryId || null, stateId: profileRegion.stateId || null, cityId: profileRegion.cityId || null, country: profileRegion.country, state: profileRegion.state, city: profileRegion.city };
  const regionQs = [
    region.countryId && `countryId=${region.countryId}`,
    region.stateId && `stateId=${region.stateId}`,
    region.cityId && `cityId=${region.cityId}`,
  ].filter(Boolean).join('&');
  const [regionPromptOpen, setRegionPromptOpen] = useState(false);
  const [regionDraft, setRegionDraft] = useState({});
  const [searchRegionOpen, setSearchRegionOpen] = useState(false);
  const [searchDraft, setSearchDraft] = useState({});
  const regionLabel = regionText(region);

  // The location page code is loaded in the background, so a tap does not wait for the download.
  useEffect(() => {
    import('./Location.jsx');
  }, []);

  // Bookmarks shown at the very top of home
  const loadSaved = useCallback(() => {
    if (!me) return;
    setSavedError(null);
    api('/me/bookmarks')
      .then((d) => setSaved(d.posts))
      .catch((err) => {
        // Keep showing what we had; only say so when there is nothing to show.
        setSavedError(err);
        setSaved((s) => s || null);
      });
  }, [me]);

  useEffect(() => {
    loadSaved();
  }, [loadSaved]);

  // Load the next interstitial quietly, so it is ready when the player taps through to a location.
  useEffect(() => {
    preloadInterstitial();
  }, []);

  // Popular spots (follow the region filter)
  useEffect(() => {
    const key = ['popular', regionQs];
    const cached = cachedValue(key);
    if (cached) setPopular(cached.locations);
    setPopularError(null);
    publicGet(`/locations/popular${regionQs ? `?${regionQs}` : ''}`, key)
      .then((d) => setPopular(d.locations))
      // Without a cached list, say that we could not load it instead of showing "no hotspots yet".
      .catch((err) => !cached && setPopularError(err));
  }, [regionQs, popularRetry]);

  // First visit: ask for the default region once (skip is remembered on this device).
  useEffect(() => {
    // Wait until the guided tour is finished, so the two popups do not overlap.
    if (!ready || !me || me.user.regionSet || !me.user.tourDone) return;
    if (localStorage.getItem('wifiplz.regionPromptDone')) return;
    setRegionDraft(me.user.region || {});
    setRegionPromptOpen(true);
  }, [ready, me]);

  const saveRegionPrompt = async () => {
    try {
      await api('/me/region', { method: 'PUT', body: { region: regionDraft } });
      localStorage.setItem('wifiplz.regionPromptDone', '1');
      setRegionPromptOpen(false);
      setFilter(null);
      await refreshMe();
    } catch (err) {
      dialog({ icon: '⚠️', title: 'Could not save', message: err.message });
    }
  };

  const skipRegionPrompt = () => {
    localStorage.setItem('wifiplz.regionPromptDone', '1');
    setRegionPromptOpen(false);
  };

  // Search with a small debounce
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults(null);
      setSearchError(null);
      return;
    }
    const t = setTimeout(() => {
      const key = ['search', q, regionQs];
      const cached = cachedValue(key);
      if (cached) setResults(cached.locations);
      setSearchError(null);
      publicGet(`/locations/search?q=${encodeURIComponent(q)}${regionQs ? `&${regionQs}` : ''}`, key)
        .then((d) => setResults(d.locations))
        .catch((err) => {
          if (cached) return;
          setSearchError(err);
          setResults(null);
        });
    }, 280);
    return () => clearTimeout(t);
  }, [query, regionQs]);

  const termsReady = useTermsReady();

  // Welcome popup for guests: once per device, the first time it is shown (not on every app start).
  useEffect(() => {
    // New users get the guided tour instead; this welcome is for returning guests. It waits for the terms too.
    if (!termsReady || !ready || !me || me.user.authType !== 'guest' || !me.user.tourDone) return;
    if (localStorage.getItem('wifiplz.welcomed')) return;
    localStorage.setItem('wifiplz.welcomed', '1');
    dialog({
      icon: '🎮',
      title: `Welcome, ${me.user.displayName}!`,
      message: 'We gave you a random player name. Browse hotspots, copy passwords, and vote on what works. Sign in with Google to keep your history.',
      confirm: 'Start playing',
      // Left button: connect Google. The Google sign-in button is on the profile page.
      secondary: GOOGLE_CLIENT_ID ? 'Sign in with Google' : null,
      onSecondary: () => navigate('/me'),
      onConfirm: null,
    });
  }, [termsReady, ready, me, dialog]);

  const showResults = results !== null || searchError !== null;
  const searchRef = useRef(null);

  return (
    <div className="page home">
      {(saved || (savedError && isConnectionError(savedError))) && (
        <section className="saved-strip pop-in">
          <div className="section-head">
            <h2>🔖 Your bookmarks</h2>
            {saved?.length > 0 && <Link className="link small" to="/bookmarks" onClick={withAd(navigate, '/bookmarks')}>View all ({saved.length}) →</Link>}
          </div>
          {!saved && <ConnectionNotice compact message={savedError?.message} onRetry={loadSaved} />}
          {saved && saved.length === 0 && (
            <p className="muted small saved-empty">No bookmarks yet. Tap Bookmark on any password to save it here.</p>
          )}
          <div className="saved-row">
            {saved?.slice(0, 6).map((p) => (
              <button key={p.id} type="button" className="card saved-tile" onClick={() => setOpenSaved(p)}>
                <strong className="saved-tile-title">{p.location.name}</strong>
                <span className="saved-tile-sid">SID: {p.ssid}</span>
                <code className="saved-tile-pw">{p.password}</code>
              </button>
            ))}
          </div>
        </section>
      )}
      <section className="hero">
        <div className="hero-bg" aria-hidden>
          <span /><span /><span />
        </div>
        <p className="kicker">PUBLIC WI-FI · SHARED BY PLAYERS</p>
        <h1 className="pixel-title">
          WIFI<span className="glow">PLZ</span>
        </h1>
        <p className="tagline">Find the password. Share the signal. Level up.</p>

        <div className="search" ref={searchRef}>
          <span className="search-icon">🔎</span>
          <input
            type="search"
            placeholder="Search a cafe, library, park…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search location"
            onFocus={() => {
              // On phones, bring the search bar to the top of the screen once the keyboard opens
              if (!window.matchMedia('(max-width: 640px)').matches) return;
              setTimeout(() => searchRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 250);
            }}
          />
          {query && (
            <button className="icon-btn" onClick={() => setQuery('')} aria-label="Clear search">✕</button>
          )}
          {showResults && (
            <div className="search-results pop-in">
              {searchError && !results && (
                <ConnectionNotice compact message={searchError.message} />
              )}
              {results?.length === 0 && (
                <div className="empty-mini">
                  <span>🤷</span>
                  <p>No hotspot found for “{query}” yet.</p>
                  <button className="btn primary small" onClick={() => navigate(`/share?name=${encodeURIComponent(query)}`)}>
                    Add this location
                  </button>
                </div>
              )}
              {results?.map((l, i) => (
                <Link key={l.id} to={`/location/${l.id}`} onClick={withAd(navigate, `/location/${l.id}`)} className="search-item" style={{ animationDelay: `${i * 40}ms` }}>
                  <div>
                    <strong>{l.name}</strong>
                    <LocationLabels labels={l.labels} />
                    <small className="muted">{shortAddress(l.address) || 'No address'} · {l.posts} password{l.posts === 1 ? '' : 's'}</small>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>

        {me && (
          <div className="search-region">
            <span>📍 Searching in <strong>{regionLabel || "All regions"}</strong></span>
            <button className="btn ghost small" onClick={() => { setSearchDraft(region); setSearchRegionOpen(true); }}>Change region</button>
          </div>
        )}

        <div className="hero-cta">
          <Link to="/share" className="btn primary big">➕ Share a Wi-Fi password</Link>
          <button className="btn ghost small tour-btn" onClick={startTour}>🧭 Take the tour</button>
        </div>
      </section>

      {me && (
        <section className="card player-card">
          <Avatar name={me.user.displayName} url={me.user.avatarUrl} size={56} />
          <div className="player-info">
            <div className="row-between">
              <h3>{me.user.displayName}</h3>
              <LevelBadge level={me.level} size="lg" />
            </div>
            <span className={`tag ${me.user.authType}`}>{me.user.authType === 'google' ? 'Google account' : 'Guest player'}</span>
            <XPBar progress={me.progress} exp={me.exp} />
          </div>
          {me.user.authType === 'guest' && (
            <div className="player-cta">
              <button className="btn ghost small" onClick={() => setLoginOpen(true)}>Save progress with Google</button>
            </div>
          )}
        </section>
      )}

      <section className="section">
        <div className="section-head">
          <h2 className="tour-hot">🔥 Popular hotspots</h2>
          <span className="muted small">Most shared spots</span>
        </div>
        {popular === null && !popularError && <div className="grid">{[0, 1, 2].map((i) => <div key={i} className="card skeleton" />)}</div>}
        {popular === null && popularError && (
          <ConnectionNotice message={popularError.message} onRetry={() => setPopularRetry((n) => n + 1)} />
        )}
        {popular && popular.length === 0 && (
          <div className="card empty">
            <div className="big-emoji float">🛰️</div>
            <h3>No hotspots yet</h3>
            <p className="muted">Be the first to share a Wi-Fi password and claim the top spot.</p>
            <Link to="/share" className="btn primary">Share the first one</Link>
          </div>
        )}
        <div className="grid">
          {popular?.map((l, i) => (
            <Link key={l.id} to={`/location/${l.id}`} onClick={withAd(navigate, `/location/${l.id}`)} className="card spot" style={{ animationDelay: `${i * 60}ms` }}>
              <h3>{l.name}</h3>
              <LocationLabels labels={l.labels} />
              <p className="muted small">{shortAddress(l.address) || 'Address not added'}</p>
              <div className="spot-stats">
                <span>🔑 {l.posts}</span>
                <span>🗳️ {l.votes}</span>
              </div>
            </Link>
          ))}
        </div>
      </section>

      <Modal open={loginOpen} onClose={() => setLoginOpen(false)} title="Save your progress">
        <p className="muted">Sign in with Google to keep your posts, votes, achievements and level, and to choose your own name.</p>
        <div className="center-col">
          <GoogleSignInButton onCredential={(c) => { setLoginOpen(false); googleLogin(c); }} />
        </div>
      </Modal>
      <SavedPostModal
        post={openSaved}
        onClose={() => {
          setOpenSaved(null);
          loadSaved();
        }}
      />
      <Modal open={searchRegionOpen} onClose={() => setSearchRegionOpen(false)} title="Search region">
        <p className="muted small">Search and popular spots show places in this region. Leave a level as “Any” to widen it.</p>
        <RegionPicker value={searchDraft} allowAny onChange={setSearchDraft} />
        <div className="row-between search-region-actions">
          <button className="btn ghost small" onClick={() => { setFilter(null); setSearchRegionOpen(false); }}>Use my default</button>
          <button className="btn primary small" onClick={() => { setFilter(searchDraft); setSearchRegionOpen(false); }}>Apply</button>
        </div>
      </Modal>
      <Modal open={regionPromptOpen} onClose={skipRegionPrompt} title="Where are you?">
        <p className="muted">Pick your country, state or province, and city. Search results and popular spots will start with your area. You can change this later in your profile.</p>
        <UseMyLocation onFound={setRegionDraft} />
        <RegionPicker value={regionDraft} onChange={setRegionDraft} />
        <div className="row-between search-region-actions">
          <button className="btn ghost small" onClick={skipRegionPrompt}>Later</button>
          <button className="btn primary small" disabled={!regionDraft.countryId} onClick={saveRegionPrompt}>Save</button>
        </div>
      </Modal>
      {ready && !me && <p className="muted center">Could not reach the server. Check that the API is running.</p>}
      <p className="muted small center attribution">
        Country, state and city names: <a href="https://github.com/dr5hn/countries-states-cities-database" target="_blank" rel="noreferrer">dr5hn/countries-states-cities-database</a> (ODbL).
      </p>
    </div>
  );
}
