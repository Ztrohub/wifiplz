import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, GOOGLE_CLIENT_ID } from '../api.js';
import { publicGet, cachedValue } from '../cache.js';
import LocationLabels from '../LocationLabels.jsx';
import { preloadInterstitial, withAd } from '../ads.js';
import { useTermsReady } from '../TermsGate.jsx';
import UseMyLocation from '../UseMyLocation.jsx';
import RegionPicker, { regionText } from '../RegionPicker.jsx';
import { useAuth, useToast } from '../state.jsx';
import { useTour } from '../tour.jsx';
import { Icon } from '../icons.jsx';
import SavedPostModal from '../SavedPostModal.jsx';
import { Avatar, ConnectionNotice, EmptyCard, GoogleSignInButton, LevelBadge, Modal, SearchBox, XPBar, shortAddress, useGoogleLogin } from '../components.jsx';

export default function Home() {
  const { me, ready, retry, error: accountError, refresh: refreshMe } = useAuth();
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
  const [searchRetry, setSearchRetry] = useState(0);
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

  // Saved passwords, shown under the search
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
    let live = true; // an answer for a region that is no longer chosen is ignored
    const key = ['popular', regionQs];
    const cached = cachedValue(key);
    setPopular(cached ? cached.locations : null);
    setPopularError(null);
    publicGet(`/locations/popular${regionQs ? `?${regionQs}` : ''}`, key)
      .then((d) => live && setPopular(d.locations))
      // Without a cached list, say that we could not load it instead of showing "no hotspots yet".
      .catch((err) => live && !cached && setPopularError(err));
    return () => {
      live = false;
    };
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
      dialog({ icon: 'alert', title: 'Could not save', message: err.message });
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
    let live = true; // a slow answer for an older search text must not replace the newer one
    const t = setTimeout(() => {
      const key = ['search', q, regionQs];
      const cached = cachedValue(key);
      if (cached) setResults(cached.locations);
      setSearchError(null);
      publicGet(`/locations/search?q=${encodeURIComponent(q)}${regionQs ? `&${regionQs}` : ''}`, key)
        .then((d) => live && setResults(d.locations))
        .catch((err) => {
          if (cached || !live) return;
          setSearchError(err);
          setResults(null);
        });
    }, 280);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [query, regionQs, searchRetry]);

  const termsReady = useTermsReady();

  // Welcome popup for guests: once per device, the first time it is shown (not on every app start).
  useEffect(() => {
    // New users get the guided tour instead; this welcome is for returning guests. It waits for the terms too.
    if (!termsReady || !ready || !me || me.user.authType !== 'guest' || !me.user.tourDone) return;
    if (localStorage.getItem('wifiplz.welcomed')) return;
    localStorage.setItem('wifiplz.welcomed', '1');
    dialog({
      icon: 'game',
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

  const loadNotice = popular === null && popularError;

  return (
    <div className="page home">
      <section className="hero">
        <h1>Find Wi-Fi <em>near you</em></h1>
        <p className="muted">Passwords for public places, shared and checked by players.</p>

        <SearchBox
          value={query}
          onChange={setQuery}
          placeholder="Search a cafe, library, park…"
          label="Search location"
          boxRef={searchRef}
          onFocus={() => {
            // On phones, bring the search bar to the top of the screen once the keyboard opens
            if (!window.matchMedia('(max-width: 640px)').matches) return;
            setTimeout(() => searchRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 250);
          }}
        >
          {showResults && (
            <div className="search-results pop-in">
              {searchError && !results && <ConnectionNotice compact error={searchError} onRetry={() => setSearchRetry((n) => n + 1)} />}
              {results?.length === 0 && (
                <div className="empty-mini">
                  <p>No hotspot found for “{query}”{regionLabel ? ` in ${regionLabel}` : ''} yet.</p>
                  <button type="button" className="btn primary small" onClick={() => navigate(`/share?name=${encodeURIComponent(query)}`)}>
                    Add this location
                  </button>
                </div>
              )}
              {results?.map((l) => (
                <Link key={l.id} to={`/location/${l.id}`} onClick={withAd(navigate, `/location/${l.id}`)} className="search-item">
                  <strong>{l.name}</strong>
                  <LocationLabels labels={l.labels} />
                  <small className="muted">{[shortAddress(l.address), l.city].filter(Boolean).join(' · ') || 'No address'} · {l.posts} password{l.posts === 1 ? '' : 's'}</small>
                </Link>
              ))}
            </div>
          )}
        </SearchBox>

        {me && (
          <button type="button" className="region-button" onClick={() => { setSearchDraft(region); setSearchRegionOpen(true); }}>
            <Icon name="pin" size={16} /> <span>{regionLabel || 'All regions'}</span> <b>Change</b>
          </button>
        )}
      </section>

      {ready && !me && !loadNotice && <ConnectionNotice compact error={accountError} onRetry={retry} />}

      {(saved?.length > 0 || (!saved && savedError)) && (
        <section className="section saved-strip">
          <div className="section-head">
            <h2>Saved</h2>
            {saved && <Link className="link small" to="/bookmarks" onClick={withAd(navigate, '/bookmarks')}>View all ({saved.length})</Link>}
          </div>
          {!saved && <ConnectionNotice compact error={savedError} onRetry={loadSaved} />}
          <div className="saved-row">
            {saved?.slice(0, 6).map((p) => (
              <button key={p.id} type="button" className="card saved-tile" onClick={() => setOpenSaved(p)}>
                <strong>{p.location.name}</strong>
                <span className="muted">{p.ssid}</span>
                <code>{p.security === 'open' ? 'No password' : p.password}</code>
              </button>
            ))}
          </div>
        </section>
      )}

      <section className="section">
        <div className="section-head">
          <h2 className="tour-hot">Popular hotspots</h2>
          <Link to="/share" className="btn primary small"><Icon name="add" size={16} /> Share Wi-Fi</Link>
        </div>
        {popular === null && !popularError && <div className="grid">{[0, 1, 2, 3].map((i) => <div key={i} className="card skeleton" />)}</div>}
        {loadNotice && <ConnectionNotice error={popularError} onRetry={() => { setPopularRetry((n) => n + 1); if (!me) retry(); }} />}
        {popular?.length === 0 && (
          <EmptyCard icon="wifi" title={regionLabel ? `No hotspots in ${regionLabel} yet` : 'No hotspots yet'} action={<Link to="/share" className="btn primary">Share the first one</Link>}>
            Share a Wi-Fi password you know, or change the region above.
          </EmptyCard>
        )}
        <div className="grid">
          {popular?.map((l, i) => (
            <Link key={l.id} to={`/location/${l.id}`} onClick={withAd(navigate, `/location/${l.id}`)} className="card spot" style={{ animationDelay: `${i * 40}ms` }}>
              <h3>{l.name}</h3>
              <LocationLabels labels={l.labels} />
              <p className="muted small">{shortAddress(l.address) || l.city || 'Address not added'}</p>
              <div className="spot-stats">
                <span title="Passwords"><Icon name="key" size={14} /> {l.posts}</span>
                <span title="Votes"><Icon name="vote" size={14} /> {l.votes}</span>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {me && (
        <section className="section card player-card">
          <Avatar name={me.user.displayName} url={me.user.avatarUrl} size={52} />
          <div className="player-info">
            <div className="row-between">
              <h3>{me.user.displayName}</h3>
              <LevelBadge level={me.level} />
            </div>
            <XPBar progress={me.progress} exp={me.exp} />
          </div>
          {me.user.authType === 'guest' && (
            <button type="button" className="btn ghost small" onClick={() => setLoginOpen(true)}>Save progress with Google</button>
          )}
        </section>
      )}
      <p className="center"><button type="button" className="btn text small" onClick={startTour}><Icon name="compass" size={16} /> Take the tour</button></p>

      <Modal open={loginOpen} onClose={() => setLoginOpen(false)} title="Save your progress">
        <p className="muted">Sign in with Google to keep your posts, saved passwords and level, and to choose your own name.</p>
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
        <div className="dialog-actions end">
          <button className="btn ghost small" onClick={() => { setFilter(null); setSearchRegionOpen(false); }}>Use my default</button>
          <button className="btn primary small" onClick={() => { setFilter(searchDraft); setSearchRegionOpen(false); }}>Apply</button>
        </div>
      </Modal>
      <Modal open={regionPromptOpen} onClose={skipRegionPrompt} title="Where are you?">
        <p className="muted">Pick your country, state or province, and city. Search results and popular spots will start with your area. You can change this later in Settings.</p>
        <UseMyLocation onFound={setRegionDraft} />
        <RegionPicker value={regionDraft} onChange={setRegionDraft} />
        <div className="dialog-actions end">
          <button className="btn ghost small" onClick={skipRegionPrompt}>Later</button>
          <button className="btn primary small" disabled={!regionDraft.countryId} onClick={saveRegionPrompt}>Save</button>
        </div>
      </Modal>
      <p className="muted small center attribution">
        Country, state and city names: <a href="https://github.com/dr5hn/countries-states-cities-database" target="_blank" rel="noreferrer">dr5hn/countries-states-cities-database</a> (ODbL).
      </p>
    </div>
  );
}
