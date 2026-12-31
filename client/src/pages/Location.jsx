import { useEffect, useRef, useState } from 'react';
import { Link, useLocation as useRouteLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { addPage, ConnectionNotice, EmptyCard, LoadingScreen, PAGE_SIZE, ShowMore } from '../components.jsx';
import { Icon } from '../icons.jsx';
import Menu from '../Menu.jsx';
import PostCard from '../PostCard.jsx';
import AddressModal from '../AddressModal.jsx';
import TakedownModal from '../TakedownModal.jsx';
import LocationLabels from '../LocationLabels.jsx';
import { regionText } from '../RegionPicker.jsx';
import { useAuth, useToast } from '../state.jsx';
import { startAdFlow } from '../ads.js';

const SORTS = [['rating', 'Best rated'], ['bookmarks', 'Most saved'], ['latest', 'Latest']];

export default function Location() {
  const { id } = useParams();
  const routeLocation = useRouteLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const sortParam = searchParams.get('sort');
  const sort = sortParam === 'latest' || sortParam === 'bookmarks' ? sortParam : 'rating';
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [addressOpen, setAddressOpen] = useState(false);
  const [takedownOpen, setTakedownOpen] = useState(false);
  const { me } = useAuth();
  const { toast, dialog } = useToast();

  const takeDownNow = () =>
    dialog({
      icon: 'ban',
      title: 'Take this location down?',
      message: 'All passwords here will be hidden and no new ones can be added. As admin, this applies right away.',
      confirm: 'Take down',
      secondary: 'Cancel',
      onConfirm: async () => {
        try {
          await api(`/locations/${id}/takedown`, { method: 'POST', body: {} });
          toast({ type: 'success', title: 'Location taken down', icon: 'ban' });
          load();
        } catch (err) {
          toast({ type: 'error', title: 'Could not take down', message: err.message });
        }
      },
    });

  // Loads the location. When the page was opened by a link with an ad, the loading screen stays until the ad flow ends too.
  // Only the newest request counts: a slow answer for another sort order is ignored.
  const requestRef = useRef(0);
  const pageUrl = (offset) => `/locations/${id}?sort=${sort}&limit=${PAGE_SIZE}&offset=${offset}`;
  const load = (adFlow = null) => {
    const request = ++requestRef.current;
    setError(null);
    return Promise.all([
      api(pageUrl(0))
        .then((d) => {
          if (request === requestRef.current) setData(d);
        })
        .catch((e) => request === requestRef.current && setError(e)),
      adFlow,
    ]).finally(() => request === requestRef.current && setLoading(false));
  };

  useEffect(() => {
    setLoading(true);
    load(startAdFlow(routeLocation.state));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, sort]);

  const location = data?.location;
  const shareUrl = location ? `/share?location=${location.id}&name=${encodeURIComponent(location.name)}` : '/share';

  // Keep the shown address in sync with the suggestion list
  const onAddressesChange = (addresses) => {
    setData((d) => ({ ...d, addresses, location: { ...d.location, address: addresses[0]?.address || null } }));
  };

  return (
    <div className="page location">
      {routeLocation.state?.back ? (
        <button type="button" className="back" onClick={() => navigate(-1)}><Icon name="back" size={16} /> Back to admin</button>
      ) : (
        <Link to="/" className="back"><Icon name="back" size={16} /> Hotspots</Link>
      )}

      {loading && !location && <LoadingScreen label="Opening this location…" />}

      {!loading && error && (error.status === 404 ? (
        <EmptyCard icon="pin" title="Location not found" action={<Link className="btn primary" to="/">Back to home</Link>}>It may have been removed.</EmptyCard>
      ) : (
        <ConnectionNotice error={error} compact={!!location} onRetry={() => { setLoading(true); load(); }} />
      ))}

      {location && (
        <>
          <section className="card location-head">
            <div className="row-between top">
              <h1>{location.name}</h1>
              {!location.takenDown && (
                <Menu
                  label="Location actions"
                  items={[
                    { icon: 'pin', label: location.address ? 'Correct address' : 'Add address', onClick: () => setAddressOpen(true) },
                    me?.user?.isAdmin
                      ? { icon: 'ban', label: 'Take down (admin)', danger: true, onClick: takeDownNow }
                      : !data.takedownRequested && { icon: 'ban', label: 'Request takedown', onClick: () => setTakedownOpen(true) },
                  ]}
                />
              )}
            </div>
            {location.takenDown ? (
              <div className="notice-bad">
                <strong>This location was taken down at the owner's request.</strong>
                <span>Its passwords are hidden, and no new passwords can be added here.</span>
              </div>
            ) : (
              <>
                <LocationLabels labels={location.labels} />
                <p className="address-text">
                  <Icon name="pin" />
                  <span>
                    {location.address || 'No address yet'}
                    <small className="muted">{regionText(location.region) || 'Region not set yet'}</small>
                  </span>
                </p>
                {data.takedownRequested && <p className="small muted">Takedown requested. An admin will review it.</p>}
              </>
            )}
          </section>

          {!location.takenDown && data.posts.length > 0 && (
            <>
              <div className="tabs" role="tablist" aria-label="Sort passwords">
                {SORTS.map(([key, label]) => (
                  <button key={key} type="button" role="tab" aria-selected={sort === key} className={sort === key ? 'on' : ''} onClick={() => setSearchParams({ sort: key }, { replace: true })}>{label}</button>
                ))}
              </div>
              <details className="explain">
                <summary>{data.total} password{data.total === 1 ? '' : 's'} · How is this sorted?</summary>
                <ul>
                  <li><b>Best rated</b> ranks by how sure voters are that a password works. One thumbs up does not beat many confirmed votes.</li>
                  <li>Votes fade: after 14 days a vote counts half as much, so a new password can overtake an old one.</li>
                  <li><b>Most saved</b> starts with the passwords most people saved. <b>Latest</b> starts with the newest.</li>
                </ul>
              </details>
            </>
          )}

          {!location.takenDown && data.posts.length === 0 && (
            <EmptyCard icon="wifi" title="No passwords here yet" action={<Link className="btn primary" to={shareUrl}>Add password</Link>}>
              Know the password? Share it and earn EXP.
            </EmptyCard>
          )}

          <div className="post-list">
            {data.posts.map((post, i) => <PostCard key={post.id} post={post} index={i % PAGE_SIZE} />)}
            <ShowMore
              shown={data.posts.length}
              total={data.total ?? data.posts.length}
              load={(offset) => api(pageUrl(offset))}
              onLoaded={(d) => setData((old) => ({ ...old, total: d.total, posts: addPage(old.posts, d.posts) }))}
            />
            {!location.takenDown && data.posts.length > 0 && (
              <Link className="btn primary full" to={shareUrl}><Icon name="add" /> Add another password</Link>
            )}
          </div>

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
