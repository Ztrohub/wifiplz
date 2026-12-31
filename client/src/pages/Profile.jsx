import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation as useRouteLocation, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { AccountNotice, addPage, Avatar, ConnectionNotice, EmptyCard, GoogleSignInButton, LevelBadge, PAGE_SIZE, ShowMore, XPBar, timeAgo, useGoogleLogin } from '../components.jsx';
import EditPostModal from '../EditPostModal.jsx';
import { Icon } from '../icons.jsx';
import Menu from '../Menu.jsx';
import PostCard from '../PostCard.jsx';
import { ProfileShareModal } from '../ProfileShare.jsx';
import ReportModal, { USER_REPORT_REASONS } from '../ReportModal.jsx';
import { useAuth, useToast } from '../state.jsx';

export default function Profile() {
  const { id } = useParams();
  const routeLocation = useRouteLocation();
  const navigate = useNavigate();
  const { me, refresh } = useAuth();
  const { toast, dialog } = useToast();
  const googleLogin = useGoogleLogin();
  const myId = me?.user?.id;
  const isOwn = !id || id === myId;

  const [other, setOther] = useState(null); // { profile, posts, total } for someone else
  const [own, setOwn] = useState(null); // { posts, total } of the current user
  const [error, setError] = useState(null);

  // Stats and EXP must reflect the latest actions (votes, posts) when this page opens
  useEffect(() => {
    if (isOwn) refresh().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOwn]);

  // Other user's profile
  const loadOther = useCallback(() => {
    setError(null);
    return api(`/users/${id}?limit=${PAGE_SIZE}`);
  }, [id]);
  useEffect(() => {
    if (isOwn) return undefined;
    let live = true;
    setOther(null);
    loadOther().then((d) => live && setOther(d)).catch((e) => live && setError(e));
    return () => {
      live = false;
    };
  }, [isOwn, loadOther]);

  // Own posts
  const loadOwnPosts = useCallback(() => {
    setError(null);
    api(`/me/posts?limit=${PAGE_SIZE}`).then(setOwn).catch(setError);
  }, []);
  useEffect(() => {
    if (isOwn && myId) loadOwnPosts();
  }, [isOwn, myId, loadOwnPosts]);

  const [editPost, setEditPost] = useState(null);
  const [sharing, setSharing] = useState(false);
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
        icon: r.blocked ? 'ban' : 'success',
      });
    } catch (e) {
      toast({ type: 'error', title: 'Could not update', message: e.message });
    } finally {
      setBlocking(false);
    }
  };

  // A ban cannot be lifted, so there is no unban action.
  const toggleBan = () => {
    dialog({
      icon: 'ban',
      title: 'Ban this user?',
      message: 'This cannot be undone. Their passwords and votes disappear for everyone else. They still see everything themselves.',
      confirm: 'Ban user',
      secondary: 'Cancel',
      onConfirm: async () => {
        try {
          await api(`/admin/users/${id}/ban`, { method: 'POST' });
          setOther((o) => (o ? { ...o, banned: true } : o));
          toast({ type: 'success', title: 'User banned', icon: 'ban' });
        } catch (err) {
          toast({ type: 'error', title: 'Could not ban', message: err.message });
        }
      },
    });
  };

  const doDelete = async (post) => {
    try {
      await api(`/posts/${post.id}`, { method: 'DELETE' });
      toast({ type: 'success', title: 'Post deleted', message: `${post.ssid} was removed.`, icon: 'delete' });
      loadOwnPosts();
      refresh().catch(() => {});
    } catch (err) {
      toast({ type: 'error', title: 'Could not delete', message: err.message });
    }
  };

  const askDelete = (post) => {
    dialog({
      icon: 'delete',
      title: 'Delete this password?',
      message: `“${post.ssid}” at ${post.location.name} will be removed, along with its votes. This cannot be undone.`,
      confirm: 'Delete',
      secondary: 'Cancel',
      onConfirm: () => doDelete(post),
    });
  };

  const profile = isOwn ? me : other?.profile;
  if (!profile && isOwn) return <AccountNotice />;
  if (!profile) {
    return (
      <div className="page">
        {error?.status === 404 ? (
          <EmptyCard icon="user" title="Player not found" action={<Link className="btn primary" to="/">Back to home</Link>}>The account may have been deleted.</EmptyCard>
        ) : error ? (
          <ConnectionNotice error={error} onRetry={() => loadOther().then(setOther).catch(setError)} />
        ) : (
          <div className="card skeleton tall" />
        )}
      </div>
    );
  }

  const list = isOwn ? own : other;
  const isGoogle = profile.user.authType === 'google';
  const achievements = profile.achievements || [];
  const unlocked = achievements.filter((a) => a.unlocked).length;

  return (
    <div className="page profile">
      {routeLocation.state?.back && (
        <button type="button" className="back" onClick={() => navigate(-1)}><Icon name="back" size={16} /> Back to admin</button>
      )}
      <section className="card profile-head">
        <div className="profile-top">
          <Avatar name={profile.user.displayName} url={profile.user.avatarUrl} size={72} />
          <div className="profile-id">
            <h1>{profile.user.displayName}</h1>
            <p className="muted small">{isGoogle ? 'Google account' : 'Guest player'} · Joined {timeAgo(profile.user.createdAt)}</p>
            <LevelBadge level={profile.level} />
          </div>
          {!isOwn && me && (
            <Menu
              label="Player actions"
              items={[
                { icon: 'flag', label: 'Report player', onClick: () => setUserReportOpen(true) },
                { icon: other.blocked ? 'undo' : 'ban', label: other.blocked ? 'Unblock player' : 'Block player', disabled: blocking, onClick: toggleBlock },
                me.user.isAdmin && { icon: 'ban', label: other.banned ? 'Banned' : 'Ban user (admin)', danger: true, disabled: other.banned, onClick: toggleBan },
              ]}
            />
          )}
        </div>
        <XPBar progress={profile.progress} exp={profile.exp} />
        <div className="button-row">
          <button type="button" className="btn ghost" onClick={() => setSharing(true)}><Icon name="share" /> Share profile</button>
          {isOwn && <Link className="btn ghost" to="/settings"><Icon name="settings" /> Settings</Link>}
        </div>
        {isOwn && !isGoogle && (
          <div className="guest-box">
            <p className="small muted">You are a guest. Sign in with Google to keep your history and choose a name.</p>
            <GoogleSignInButton onCredential={googleLogin} />
          </div>
        )}
        {!isOwn && other.blocked && <p className="small muted">You blocked this player. Their posts are hidden for you.</p>}
      </section>

      <section className="stats">
        <div className="card stat"><b>{profile.stats.posts}</b><span>Shared</span></div>
        <div className="card stat"><b>{profile.stats.votes}</b><span>Votes cast</span></div>
        <div className="card stat"><b>{profile.stats.useful}</b><span>Trusted</span></div>
      </section>

      <section className="section">
        <div className="section-head">
          <h2>Achievements</h2>
          <span className="muted small">{unlocked} of {achievements.length} unlocked</span>
        </div>
        <div className="achv-grid">
          {achievements.map((a) => (
            <div key={a.code} className={`card achv ${a.unlocked ? 'unlocked' : 'locked'}`}>
              <span className="achv-icon"><Icon name={a.unlocked ? a.code : 'lock'} size={22} /></span>
              <div>
                <strong>{a.name}</strong>
                <small className="muted">{a.desc}</small>
              </div>
              <span className="exp-tag">+{a.exp} EXP</span>
            </div>
          ))}
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <h2>{isOwn ? 'My posts' : `Shared by ${profile.user.displayName}`}</h2>
          {isOwn && <Link className="link small" to="/bookmarks">Saved passwords</Link>}
        </div>
        {!list && error && <ConnectionNotice error={error} onRetry={loadOwnPosts} />}
        {!list && !error && <div className="card skeleton tall" />}
        {list?.posts.length === 0 && (
          <EmptyCard icon="wifi" title="Nothing shared yet" action={isOwn && <Link className="btn primary" to="/share">Share a Wi-Fi</Link>} />
        )}
        <div className="post-list">
          {list?.posts.map((p, i) => (
            <PostCard key={p.id} post={p} showLocation index={i % PAGE_SIZE} manage={isOwn} onEdit={setEditPost} onDelete={askDelete} />
          ))}
          {list && (
            <ShowMore
              shown={list.posts.length}
              total={list.total ?? list.posts.length}
              load={(offset) => api(`${isOwn ? '/me/posts' : `/users/${id}`}?limit=${PAGE_SIZE}&offset=${offset}`)}
              onLoaded={(d) => (isOwn ? setOwn : setOther)((old) => ({ ...old, total: d.total, posts: addPage(old.posts, d.posts) }))}
            />
          )}
        </div>
      </section>

      {sharing && <ProfileShareModal profile={profile} onClose={() => setSharing(false)} />}
      {userReportOpen && (
        <ReportModal endpoint={`/users/${id}/report`} title="Report this player" reasons={USER_REPORT_REASONS} onClose={() => setUserReportOpen(false)} />
      )}
      <EditPostModal post={editPost} onClose={() => setEditPost(null)} onSaved={loadOwnPosts} />
    </div>
  );
}
