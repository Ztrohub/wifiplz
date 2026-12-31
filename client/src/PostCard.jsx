import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { withAd } from './ads.js';
import { api } from './api.js';
import { Avatar, LevelBadge, shortAddress, timeAgo, useCopy } from './components.jsx';
import { Icon } from './icons.jsx';
import Menu from './Menu.jsx';
import ReportModal, { REPORT_REASONS } from './ReportModal.jsx';
import { useAuth, useToast } from './state.jsx';
import { SECURITY_TYPES, wifiString } from './wifi.js';

// Password (and username) of a network with a copy button. Shared by the post card and the saved-password popup.
export function NetworkSecret({ post }) {
  const { openQr } = useToast();
  const copy = useCopy();
  const type = SECURITY_TYPES.find((t) => t.id === post.security);
  const canQr = !!wifiString(post);
  const qrButton = canQr && (
    <button type="button" className="icon-btn" onClick={() => openQr(post)} aria-label="Show QR code" title="Show QR code">
      <Icon name="qr" />
    </button>
  );

  if (post.security === 'open') {
    return (
      <div className="pw-row">
        <span className="pw-open"><Icon name="open" /> No password needed</span>
        {qrButton}
      </div>
    );
  }
  return (
    <div className="pw-box">
      {post.security === 'portal' && <p className="small muted pw-note"><Icon name={type.icon} size={15} /> Join first, then enter this on the login page.</p>}
      {post.usesUsername && (
        <div className="pw-row">
          <div className="pw-value">
            <span className="field-label">Username</span>
            <code className="pw">{post.username}</code>
          </div>
          <button type="button" className="icon-btn" onClick={() => copy(post.username, 'Username')} aria-label="Copy username" title="Copy username">
            <Icon name="copy" />
          </button>
        </div>
      )}
      <div className="pw-row">
        <div className="pw-value">
          <span className="field-label">Password</span>
          <code className="pw">{post.password}</code>
        </div>
        {qrButton}
        <button type="button" className="btn primary copy-btn" onClick={() => copy(post.password, 'Password')}>
          <Icon name="copy" /> Copy
        </button>
      </div>
    </div>
  );
}

// manage: adds Edit and Delete to the menu (your own posts). The parent handles both, via onEdit / onDelete.
export default function PostCard({ post: initial, showLocation = false, index = 0, manage = false, onEdit, onDelete }) {
  const navigate = useNavigate();
  const { me, refresh } = useAuth();
  const { toast, celebrate, dialog } = useToast();
  const [gone, setGone] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [post, setPost] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(!!initial.bookmarked);

  useEffect(() => {
    setPost(initial);
    setSaved(!!initial.bookmarked);
  }, [initial]);

  const isOwn = me?.user?.id === post.author.id;
  const total = post.up + post.down;
  const upPct = total ? (post.up / total) * 100 : 0;
  const verdict =
    total >= 2 && post.down > post.up
      ? { cls: 'bad', icon: 'alert', text: 'Reported not working' }
      : post.up >= 3 && post.up > post.down
        ? { cls: 'good', icon: 'success', text: 'Confirmed working' }
        : null;

  // Clicking the vote you already gave cancels it. Clicking the other one changes it.
  const vote = async (value) => {
    if (busy) return;
    const next = post.myVote === value ? 0 : value;
    setBusy(true);
    try {
      const res = await api(`/posts/${post.id}/vote`, { method: 'POST', body: { value: next } });
      setPost((p) => ({ ...p, myVote: res.myVote, up: res.up, down: res.down, confirmedAt: next === 1 ? new Date().toISOString() : p.confirmedAt }));
      const title = next === 0 ? 'Vote removed' : next === 1 ? 'Marked as working' : 'Marked as not working';
      toast({ type: next === -1 ? 'info' : 'success', title, message: next === 0 ? 'You can vote again at any time.' : 'Thanks for helping others get online.', icon: next === 1 ? 'up' : next === -1 ? 'down' : 'undo' });
      celebrate(res.newAchievements);
      refresh().catch(() => {});
    } catch (err) {
      toast({ type: 'error', title: 'Vote not saved', message: err.message });
    } finally {
      setBusy(false);
    }
  };

  // Saved passwords are private to the person who saved them. The count is public and updates straight away.
  const toggleSaved = async () => {
    const next = !saved;
    const before = post.bookmarks || 0;
    setSaved(next);
    setPost((p) => ({ ...p, bookmarks: Math.max(0, before + (next ? 1 : -1)) }));
    try {
      await api(`/posts/${post.id}/bookmark`, { method: next ? 'POST' : 'DELETE' });
      toast({ type: 'success', title: next ? 'Saved' : 'Removed from Saved', message: next ? 'Find it under Saved.' : '', icon: 'bookmark', duration: 2200 });
    } catch (err) {
      setSaved(!next);
      setPost((p) => ({ ...p, bookmarks: before }));
      toast({ type: 'error', title: 'Could not save', message: err.message });
    }
  };

  const adminDelete = () =>
    dialog({
      icon: 'delete',
      title: 'Delete this password?',
      message: 'As admin you are removing another player’s password. This cannot be undone.',
      confirm: 'Delete',
      secondary: 'Cancel',
      onConfirm: async () => {
        try {
          await api(`/posts/${post.id}`, { method: 'DELETE' });
          setGone(true);
          toast({ type: 'success', title: 'Password deleted', icon: 'delete' });
        } catch (err) {
          toast({ type: 'error', title: 'Could not delete', message: err.message });
        }
      },
    });

  if (gone) return null;

  const upActive = isOwn || post.myVote === 1;
  const downActive = post.myVote === -1;

  return (
    <article className="card post" style={{ animationDelay: `${Math.min(index, 8) * 60}ms` }}>
      <header className="post-head">
        <div className="post-title">
          {showLocation ? (
            <>
              <h3><Link to={`/location/${post.location.id}`} onClick={withAd(navigate, `/location/${post.location.id}`)}>{post.location.name}</Link></h3>
              {post.location.address && <p className="muted small" title={post.location.address}>{shortAddress(post.location.address)}</p>}
              <p className="post-ssid"><Icon name="wifi" size={16} /> <span>{post.ssid}</span></p>
            </>
          ) : (
            <>
              <span className="field-label">Network</span>
              <h3>{post.ssid}</h3>
            </>
          )}
          {verdict && <span className={`verdict ${verdict.cls}`}><Icon name={verdict.icon} size={14} /> {verdict.text}</span>}
        </div>
        <Menu
          label="More actions"
          items={[
            manage && { icon: 'edit', label: 'Edit', onClick: () => onEdit?.(post) },
            manage && { icon: 'delete', label: 'Delete', danger: true, onClick: () => onDelete?.(post) },
            !isOwn && { icon: 'flag', label: 'Report', onClick: () => setReportOpen(true) },
            me?.user?.isAdmin && !isOwn && { icon: 'delete', label: 'Delete (admin)', danger: true, onClick: adminDelete },
          ]}
        />
      </header>

      <NetworkSecret post={post} />

      <div className="meter-block">
        <div className="meter" role="img" aria-label={total ? `${post.up} voters say it works, ${post.down} say it does not` : 'No votes yet'}>
          {total > 0 && <div className="meter-up" style={{ width: `${upPct}%` }} />}
          {total > 0 && <div className="meter-down" style={{ width: `${100 - upPct}%` }} />}
        </div>
        <p className="meter-legend small muted">
          <span>{total ? `${Math.round(upPct)}% of ${total} ${total === 1 ? 'voter says' : 'voters say'} it works` : 'No votes yet'}</span>
          <span>{post.confirmedAt ? `Last confirmed ${timeAgo(post.confirmedAt)}` : 'Not confirmed by others yet'}</span>
        </p>
      </div>

      <div className="votes">
        <button type="button" className={`vote up ${upActive ? 'active' : ''}`} onClick={() => vote(1)} disabled={busy || isOwn} aria-pressed={upActive}
          title={isOwn ? 'Your own post always starts with your thumbs up' : post.myVote === 1 ? 'Tap again to remove your vote' : 'This password works'}>
          <Icon name="up" /> Works <b>{post.up}</b>
        </button>
        <button type="button" className={`vote down ${downActive ? 'active' : ''}`} onClick={() => vote(-1)} disabled={busy || isOwn} aria-pressed={downActive}
          title={isOwn ? 'You cannot vote on your own password' : post.myVote === -1 ? 'Tap again to remove your vote' : 'This password does not work'}>
          <Icon name="down" /> Doesn't work <b>{post.down}</b>
        </button>
        <button type="button" className={`vote save ${saved ? 'active' : ''}`} onClick={toggleSaved} aria-pressed={saved}
          aria-label={`${saved ? 'Remove from Saved' : 'Save this password'}. Saved by ${post.bookmarks || 0}`} title={saved ? 'Remove from Saved' : 'Save this password'}>
          <Icon name="bookmark" filled={saved} /> <b>{post.bookmarks || 0}</b>
        </button>
      </div>

      <footer className="author-row">
        <Avatar name={post.author.displayName} url={post.author.avatarUrl} size={26} />
        <Link to={`/user/${post.author.id}`} className="author link">{post.author.displayName}</Link>
        <LevelBadge level={post.author.level} />
        <span className="muted small">{post.changedAt ? `Updated ${timeAgo(post.changedAt)}` : `Shared ${timeAgo(post.createdAt)}`}</span>
      </footer>
      {reportOpen && <ReportModal endpoint={`/posts/${post.id}/report`} title="Report this password" reasons={REPORT_REASONS} onClose={() => setReportOpen(false)} />}
    </article>
  );
}
