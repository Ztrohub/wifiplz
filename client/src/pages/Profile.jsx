import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation as useRouteLocation, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth, useToast } from '../state.jsx';
import { useTour } from '../tour.jsx';
import { Avatar, ConnectionNotice, GoogleSignInButton, LevelBadge, Modal, PostCard, XPBar, timeAgo, useGoogleLogin } from '../components.jsx';
import EditPostModal from '../EditPostModal.jsx';
import RegionPicker, { regionText } from '../RegionPicker.jsx';
import { ProfileShareModal } from '../ProfileShare.jsx';
import UseMyLocation from '../UseMyLocation.jsx';
import ReportModal, { USER_REPORT_REASONS } from '../ReportModal.jsx';
import { adPrivacyChoicesRequired, adsEnabled, openAdPrivacyChoices } from '../ads.js';

// Your default region (used when searching). Change it any time.
function RegionEditor({ region, onSaved }) {
  const { toast } = useToast();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({});
  const [saving, setSaving] = useState(false);
  const current = regionText(region);

  const save = async () => {
    setSaving(true);
    try {
      await api('/me/region', { method: 'PUT', body: { region: draft } });
      await onSaved();
      setEditing(false);
      toast({ type: 'success', title: 'Region saved', message: `Your default region is now ${regionText(draft) || 'updated'}.`, icon: '📍' });
    } catch (err) {
      toast({ type: 'error', title: 'Could not save region', message: err.message });
    } finally {
      setSaving(false);
    }
  };

  if (!editing) {
    return (
      <div className="region-line">
        <span className="small">📍 {current || 'Region not set'}</span>
        <button className="btn ghost small" onClick={() => { setDraft(region || {}); setEditing(true); }}>Change region</button>
      </div>
    );
  }
  return (
    <div className="region-edit pop-in">
      <UseMyLocation onFound={setDraft} />
      <RegionPicker value={draft} onChange={setDraft} />
      <div className="row-between search-region-actions">
        <button type="button" className="btn ghost small" onClick={() => setEditing(false)}>Cancel</button>
        <button type="button" className="btn primary small" disabled={!draft.countryId || saving} onClick={save}>{saving ? 'Saving…' : 'Save region'}</button>
      </div>
    </div>
  );
}

export default function Profile() {
  const { id } = useParams();
  const routeLocation = useRouteLocation();
  const navigate = useNavigate();
  const { me, refresh } = useAuth();
  const { toast, celebrate } = useToast();
  const googleLogin = useGoogleLogin();
  const { start: startTour } = useTour();
  const isOwn = !id || id === me?.user?.id;

  const [other, setOther] = useState(null); // { profile, posts } for someone else
  const [own, setOwn] = useState(null); // posts of the current user
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [bookmarks, setBookmarks] = useState(null); // private: only loaded for your own profile
  const [bookmarksError, setBookmarksError] = useState(null);
  const [ownError, setOwnError] = useState(null);

  useEffect(() => {
    if (isOwn && me) {
      setBookmarksError(null);
      api('/me/bookmarks').then((d) => setBookmarks(d.posts)).catch((err) => setBookmarksError(err));
    }
  }, [isOwn, me?.user?.id]);

  // Stats and EXP must reflect the latest actions (votes, posts) when this page opens
  useEffect(() => {
    if (isOwn) refresh().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOwn]);

  const profile = isOwn ? me : other?.profile;

  // Other user's profile
  useEffect(() => {
    if (isOwn) return;
    setOther(null);
    setError('');
    api(`/users/${id}`)
      .then(setOther)
      .catch((e) => setError(e.message));
  }, [id, isOwn]);

  // Own posts
  const loadOwnPosts = useCallback(() => {
    setOwnError(null);
    api('/me/posts').then((d) => setOwn(d.posts)).catch((err) => setOwnError(err));
  }, []);

  useEffect(() => {
    if (isOwn && me) loadOwnPosts();
  }, [isOwn, me, loadOwnPosts]);

  const [editPost, setEditPost] = useState(null);
  const [sharing, setSharing] = useState(false);
  const { dialog } = useToast();
  const { logout } = useAuth();
  const [userReportOpen, setUserReportOpen] = useState(false);
  const [blocking, setBlocking] = useState(false);

  const toggleBlock = async () => {
    setBlocking(true);
    try {
      const r = await api(`/users/${id}/block`, { method: other?.blocked ? 'DELETE' : 'POST' });
      setOther((o) => (o ? { ...o, blocked: r.blocked } : o));
      toast({
        type: 'success',
        title: r.blocked ? 'Player blocked' : 'Player unblocked',
        message: r.blocked ? 'Their posts are hidden for you.' : 'Their posts are visible again.',
        icon: r.blocked ? '🚫' : '✅',
      });
    } catch (e) {
      toast({ type: 'error', title: 'Could not update', message: e.message });
    } finally {
      setBlocking(false);
    }
  };
  // The ad choices button only appears where Google requires it (EEA, UK, Switzerland).
  const [adChoicesNeeded, setAdChoicesNeeded] = useState(false);
  useEffect(() => {
    adPrivacyChoicesRequired().then(setAdChoicesNeeded).catch(() => setAdChoicesNeeded(false));
  }, []);

  const askLogout = () =>
    dialog({
      icon: '🚪',
      title: 'Log out of this account?',
      message: 'Your history will be hidden on this device until you sign in with Google again. Nothing is deleted.',
      confirm: 'Log out',
      secondary: 'Cancel',
      onConfirm: async () => {
        try {
          await logout();
          toast({ type: 'success', title: 'Logged out', message: 'You are a guest again.', icon: '👋' });
        } catch (err) {
          toast({ type: 'error', title: 'Could not log out', message: err.message });
        }
      },
    });

  // Deletes the account and all its data on the server, then starts again as a new guest on this device.
  const askDeleteAccount = () =>
    dialog({
      icon: '🗑️',
      title: 'Delete your account?',
      message: 'Your passwords, votes, bookmarks and achievements are deleted for good. This cannot be undone.',
      confirm: 'Delete account',
      secondary: 'Cancel',
      onConfirm: async () => {
        try {
          await api('/me', { method: 'DELETE' });
          await logout();
          toast({ type: 'success', title: 'Account deleted', message: 'You are a new guest now.', icon: '👋' });
          navigate('/');
        } catch (err) {
          toast({ type: 'error', title: 'Could not delete the account', message: err.message });
        }
      },
    });

  // A ban cannot be lifted, so there is no unban action.
  const toggleBan = () => {
    dialog({
      icon: '⛔',
      title: 'Ban this user?',
      message: 'This cannot be undone. Their passwords, votes and bookmarks disappear for everyone else. They still see everything themselves.',
      confirm: 'Ban user',
      secondary: 'Cancel',
      onConfirm: async () => {
        try {
          await api(`/admin/users/${id}/ban`, { method: 'POST' });
          setOther((o) => (o ? { ...o, banned: true } : o));
          toast({ type: 'success', title: 'User banned', message: '', icon: '⛔' });
        } catch (err) {
          toast({ type: 'error', title: 'Could not ban', message: err.message });
        }
      },
    });
  };


  const doDelete = async (post) => {
    try {
      await api(`/posts/${post.id}`, { method: 'DELETE' });
      toast({ type: 'success', title: 'Post deleted', message: `${post.ssid} was removed.`, icon: '🗑️' });
      loadOwnPosts();
      refresh().catch(() => {});
    } catch (err) {
      toast({ type: 'error', title: 'Could not delete', message: err.message });
    }
  };

  const askDelete = (post) => {
    dialog({
      icon: '🗑️',
      title: 'Delete this password?',
      message: `“${post.ssid}” at ${post.location.name} will be removed, along with its votes and bookmarks. This cannot be undone.`,
      confirm: 'Delete',
      secondary: 'Cancel',
      onConfirm: () => doDelete(post),
    });
  };

  useEffect(() => {
    if (me) setName(me.user.displayName);
  }, [me]);

  const saveName = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api('/me', { method: 'PATCH', body: { displayName: name } });
      await refresh();
      setEditing(false);
      toast({ type: 'success', title: 'Name updated', message: `You are now ${name.trim()}.`, icon: '✏️' });
    } catch (err) {
      toast({ type: 'error', title: 'Could not save name', message: err.message });
    } finally {
      setSaving(false);
    }
  };

  if (error) {
    return (
      <div className="page">
        <div className="card empty"><div className="big-emoji">👻</div><h3>{error}</h3></div>
      </div>
    );
  }
  if (!profile) return <div className="page"><div className="card skeleton tall" /></div>;

  const posts = isOwn ? own : other?.posts;
  const isGoogle = profile.user.authType === 'google';
  const achievements = profile.achievements || [];
  const unlocked = achievements.filter((a) => a.unlocked).length;

  return (
    <div className="page profile">
      {routeLocation.state?.back && (
        <button type="button" className="btn ghost small back-btn" onClick={() => navigate(-1)}>← Back to admin</button>
      )}
      <section className="card profile-head">
        <div className="profile-top">
          <Avatar name={profile.user.displayName} url={profile.user.avatarUrl} size={84} />
          <div className="profile-id">
            <div className="row-between wrap">
              <h1>{profile.user.displayName}</h1>
              <LevelBadge level={profile.level} size="lg" />
            </div>
            <span className={`tag ${profile.user.authType}`}>{isGoogle ? 'Google account' : 'Guest player'}</span>
            <p className="muted small">Joined {timeAgo(profile.user.createdAt)}</p>
          </div>
        </div>
        <div className="profile-info">
          <XPBar progress={profile.progress} exp={profile.exp} />
          <div className="profile-actions">
            <button className="btn ghost small" onClick={() => setSharing(true)}>📤 Share profile</button>
            {isOwn && <button className="btn ghost small" onClick={startTour}>🧭 Replay tour</button>}
            {isOwn && adsEnabled() && adChoicesNeeded && (
              <button className="btn ghost small" onClick={() => openAdPrivacyChoices().catch((err) => toast({ type: 'error', title: 'Could not open ad choices', message: err.message }))}>
                ⚙️ Ad privacy choices
              </button>
            )}
            {isOwn && me && <button className="btn ghost small danger" onClick={askDeleteAccount}>🗑️ Delete account</button>}
            {me?.user?.isAdmin && !isOwn && other && (
              other.banned
                ? <button className="btn ghost small danger" disabled>⛔ Banned</button>
                : <button className="btn ghost small danger" onClick={toggleBan}>⛔ Ban user</button>
            )}
            {!isOwn && me && (
              <button className="btn ghost small" onClick={() => setUserReportOpen(true)}>🚩 Report user</button>
            )}
            {!isOwn && me && other && (
              <button className="btn ghost small" onClick={toggleBlock} disabled={blocking}>
                {other.blocked ? '✅ Unblock user' : '🚫 Block user'}
              </button>
            )}
            {userReportOpen && (
              <ReportModal endpoint={`/users/${id}/report`} title="Report this player" reasons={USER_REPORT_REASONS} onClose={() => setUserReportOpen(false)} />
            )}
          </div>

          {isOwn && isGoogle && (
            <button className="btn ghost small danger" onClick={askLogout}>🚪 Log out</button>
          )}
          {isOwn && <RegionEditor region={profile.user.region} onSaved={refresh} />}

          {isOwn && (
            isGoogle ? (
              <>
                <button className="btn ghost small" onClick={() => setEditing(true)}>✏️ Change name</button>
                <Modal open={editing} onClose={() => { setEditing(false); setName(me.user.displayName); }} title="Change your name">
                  <form className="name-edit popup" onSubmit={saveName}>
                    <label className="name-label">
                      <span className="small muted">Display name (2 to 24 characters)</span>
                      <input className="name-field" value={name} onChange={(e) => setName(e.target.value)} maxLength={24} minLength={2} autoFocus />
                    </label>
                    <div className="dialog-actions">
                      <button type="button" className="btn ghost" onClick={() => { setEditing(false); setName(me.user.displayName); }}>Cancel</button>
                      <button className="btn primary" disabled={saving}>{saving ? 'Saving…' : 'Save name'}</button>
                    </div>
                  </form>
                </Modal>
              </>
            ) : (
              <div className="guest-box">
                <p className="small">Guest names are random. Sign in with Google to keep your history and choose a name.</p>
                <GoogleSignInButton onCredential={googleLogin} />
              </div>
            )
          )}
        </div>
      </section>

      {isOwn && (
        <section className="profile-menu">
          <Link className="card menu-item" to="/feedback"><span>💌</span> Send feedback</Link>
          {profile.user.isAdmin && <Link className="card menu-item" to="/admin"><span>🛠️</span> Admin panel</Link>}
        </section>
      )}

      {sharing && <ProfileShareModal profile={profile} onClose={() => setSharing(false)} />}

      <section className="stats">
        <div className="card stat"><b>{profile.stats.posts}</b><span>Passwords shared</span></div>
        <div className="card stat"><b>{profile.stats.votes}</b><span>Votes cast</span></div>
        <div className="card stat"><b>{profile.stats.useful}</b><span>Trusted posts</span></div>
      </section>

      <section className="section">
        <div className="section-head">
          <h2>🏆 Achievements</h2>
          <span className="muted small">{unlocked} / {achievements.length} unlocked</span>
        </div>
        <div className="achv-grid">
          {achievements.map((a, i) => (
            <div
              key={a.code}
              className={`card achv ${a.unlocked ? 'unlocked' : 'locked'}`}
              style={{ animationDelay: `${i * 50}ms` }}
              title={a.desc}
            >
              <span className={`achv-icon ${a.unlocked ? 'bounce' : ''}`}>{a.unlocked ? a.icon : '🔒'}</span>
              <strong>{a.name}</strong>
              <small className="muted">{a.desc}</small>
              <span className="exp-tag">+{a.exp} EXP</span>
            </div>
          ))}
        </div>
      </section>

      {isOwn && (
        <section className="section">
          <div className="section-head">
            <h2>🔖 Bookmarked</h2>
            <span className="muted small">Only you can see this</span>
          </div>
          {bookmarks === null && bookmarksError && <ConnectionNotice compact message={bookmarksError.message} onRetry={() => { setBookmarksError(null); api('/me/bookmarks').then((d) => setBookmarks(d.posts)).catch((err) => setBookmarksError(err)); }} />}
          {bookmarks === null && !bookmarksError && <div className="card skeleton" />}
          {bookmarks && bookmarks.length === 0 && <p className="muted">No bookmarks yet.</p>}
          <div className="post-list">
            {bookmarks?.map((p, i) => <PostCard key={p.id} post={p} showLocation index={i} />)}
          </div>
        </section>
      )}

      <section className="section">
        <div className="section-head">
          <h2>📶 {isOwn ? 'My posts' : `${profile.user.displayName}'s posts`}</h2>
        </div>
        {posts === null && ownError && isOwn && <ConnectionNotice message={ownError.message} onRetry={loadOwnPosts} />}
        {posts === null && !(ownError && isOwn) && <div className="card skeleton tall" />}
        {posts && posts.length === 0 && (
          <div className="card empty">
            <div className="big-emoji float">🫙</div>
            <h3>Nothing shared yet</h3>
            <p className="muted">{isOwn ? 'Share a password to start filling this page.' : 'No passwords shared yet.'}</p>
          </div>
        )}
        <div className="post-list">
          {posts?.map((p, i) => (
            <PostCard
              key={p.id}
              post={p}
              showLocation
              index={i}
              manage={isOwn}
              onEdit={setEditPost}
              onDelete={askDelete}
            />
          ))}
        </div>
      </section>

      <EditPostModal post={editPost} onClose={() => setEditPost(null)} onSaved={loadOwnPosts} />
    </div>
  );
}
