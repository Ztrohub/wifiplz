import { Fragment, useEffect, useState } from 'react';
import { Link, useLocation as useRouteLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { LoadingScreen, PostCard } from '../components.jsx';
import AddressModal from '../AddressModal.jsx';
import TakedownModal from '../TakedownModal.jsx';
import LocationLabels from '../LocationLabels.jsx';
import { regionText } from '../RegionPicker.jsx';
import { useAuth, useToast } from '../state.jsx';
import { startAdFlow } from '../ads.js';

export default function Location() {
  const { id } = useParams();
  const routeLocation = useRouteLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const sortParam = searchParams.get('sort');
  const sort = sortParam === 'latest' || sortParam === 'bookmarks' ? sortParam : 'rating';
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [addressOpen, setAddressOpen] = useState(false);
  const [takedownOpen, setTakedownOpen] = useState(false);
  const { me } = useAuth();
  const { toast, dialog } = useToast();

  const takeDownNow = () =>
    dialog({
      icon: '🚫',
      title: 'Take this location down?',
      message: 'All passwords here will be hidden and no new ones can be added. As admin, this applies right away.',
      confirm: 'Take down',
      secondary: 'Cancel',
      onConfirm: async () => {
        try {
          await api(`/locations/${id}/takedown`, { method: 'POST', body: {} });
          toast({ type: 'success', title: 'Location taken down', message: '', icon: '🚫' });
          load();
        } catch (err) {
          toast({ type: 'error', title: 'Could not take down', message: err.message });
        }
      },
    });

  // Loads the location. When the page was opened by a link with an ad, the loading screen stays until the ad flow ends too.
  const load = (adFlow = null) =>
    Promise.all([
      api(`/locations/${id}?sort=${sort}`)
        .then((d) => {
          setData(d);
          setError('');
        })
        .catch((e) => setError(e.message)),
      adFlow,
    ]).finally(() => setLoading(false));

  useEffect(() => {
    setLoading(true);
    load(startAdFlow(routeLocation.state));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, sort]);

  const location = data?.location;

  // Keep the shown address in sync with the suggestion list
  const onAddressesChange = (addresses) => {
    setData((d) => ({ ...d, addresses, location: { ...d.location, address: addresses[0]?.address || null } }));
  };

  return (
    <div className="page location">
      {routeLocation.state?.back ? (
        <button type="button" className="back link" onClick={() => navigate(-1)}>← Back to admin</button>
      ) : (
        <Link to="/" className="back link">← Back to hotspots</Link>
      )}

      {loading && !data && !error && <LoadingScreen label="Opening this location…" />}

      {error && (
        <div className="card empty">
          <div className="big-emoji">🫥</div>
          <h3>{error}</h3>
          <Link className="btn primary" to="/">Go home</Link>
        </div>
      )}

      {location && (
        <>
          <section className="card location-head">
            <div className="location-title">
              <h1>{location.name}</h1>
              {!location.takenDown && <LocationLabels labels={location.labels} />}
              {!location.takenDown && <p className="muted small location-region address-text"><span className="address-pin" aria-hidden="true">📍</span><span>{regionText(location.region) || 'Region not set yet'}</span></p>}
              {location.takenDown ? (
                <div className="takedown-banner">
                  <strong>🚫 This location has been taken down at the owner's request.</strong>
                  <span>Its passwords are hidden, and no new passwords can be added here.</span>
                </div>
              ) : (
                <>
                  <p className="address-line">
                    <span className="address-text"><span className="address-pin" aria-hidden="true">📍</span><span>{location.address || 'No address yet'}</span></span>
                    <button type="button" className="btn ghost small" onClick={() => setAddressOpen(true)}>
                      {location.address ? 'Correct address' : 'Add address'}
                    </button>
                  </p>
                  <p className="small muted">{data.posts.length} password{data.posts.length === 1 ? '' : 's'} shared</p>
                  {data.takedownRequested ? (
                    <p className="small muted">✔ Takedown requested. An admin will review it.</p>
                  ) : (
                    me?.user?.isAdmin ? (
                      <button type="button" className="link-button small" onClick={takeDownNow}>🚫 Take down this location (admin)</button>
                    ) : (
                      <button type="button" className="link-button small" onClick={() => setTakedownOpen(true)}>Request takedown</button>
                    )
                  )}
                </>
              )}
            </div>
          </section>

          <div className="toolbar">
            <div className="admin-tabs sort-tabs" role="tablist">
              <button className={sort === 'rating' ? 'on' : ''} onClick={() => setSearchParams({ sort: 'rating' })}>⭐ Best rated</button>
              <button className={sort === 'bookmarks' ? 'on' : ''} onClick={() => setSearchParams({ sort: 'bookmarks' })}>🔖 Bookmarks</button>
              <button className={sort === 'latest' ? 'on' : ''} onClick={() => setSearchParams({ sort: 'latest' })}>🕒 Latest</button>
            </div>
          </div>

          {!location.takenDown && (
          <details className="explain card">
            <summary>How “Best rated” works</summary>
            <ul>
              <li>Every password is ranked by how confidently voters say it works, not just by the number of thumbs up.</li>
              <li>A password with 1 thumbs up and no thumbs down does not beat one with many confirmed votes. Its score stays low until more people agree.</li>
              <li>Votes lose weight over time: after 14 days a vote counts half as much. So when the Wi-Fi password changes, the new password can overtake the old one once it collects its own votes.</li>
              <li>Ties are broken by total thumbs up, then by the number of voters.</li>
              <li>“Bookmarks” shows the passwords that the most people have saved first. Ties go to the higher Best rated score.</li>
              <li>“Latest” simply shows the newest passwords first.</li>
            </ul>
          </details>
          )}

          {loading && !data && <div className="card skeleton tall" />}

          {data && !location.takenDown && data.posts.length === 0 && (
            <div className="card empty">
              <div className="big-emoji float">📡</div>
              <h3>No passwords here yet</h3>
              <p className="muted">Know the password? Share it and earn your first EXP.</p>
              <Link className="btn primary" to={`/share?location=${location.id}&name=${encodeURIComponent(location.name)}`}>Add password</Link>
            </div>
          )}

          <div className="post-list">
            {data?.posts.map((post, i) => (
              <Fragment key={post.id}>
                <PostCard post={post} index={i} />
              </Fragment>
            ))}
          </div>

          {data && !location.takenDown && data.posts.length > 0 && (
            <Link className="fab" to={`/share?location=${location.id}&name=${encodeURIComponent(location.name)}`}>➕ Add password</Link>
          )}

          {takedownOpen && (
            <TakedownModal
              locationId={location.id}
              locationName={location.name}
              onDone={() => { setTakedownOpen(false); load(); }}
              onClose={() => setTakedownOpen(false)}
            />
          )}

          {addressOpen && (
            <AddressModal
              locationId={location.id}
              addresses={data.addresses || []}
              currentRegion={location.region}
              onChange={onAddressesChange}
              onClose={() => setAddressOpen(false)}
            />
          )}
        </>
      )}
    </div>
  );
}
